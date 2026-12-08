// Contexto de transacciones (compras / solicitudes QR / recibos).
//
// Flujo (ver supabase/pedidos.sql):
//   · Efectivo -> `crearPedido`: compra inmediata y atómica (descuenta stock y genera el recibo).
//   · QR       -> `crearPedido`: queda "pendiente" (sin recibo, sin descontar stock);
//                 el cliente sube el comprobante con `adjuntarComprobante`.
//   · El administrador decide: `confirmarPedido` (aprueba: descuenta stock y genera el recibo)
//                              o `rechazarPedido` (con motivo).
//   · El cliente puede cancelar una solicitud pendiente: `cancelarPedido`.
// Todo ocurre en funciones SQL atómicas; la app no tiene ningún método alternativo inseguro.

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { Alert } from 'react-native';

import { supabase } from '@/supabase';

import { useAuth } from './AuthContext';
import { CartItem } from './CartContext';
import { subirComprobante } from '@/utils/comprobantes';

export type EstadoPedido = 'pendiente' | 'completado' | 'rechazado' | 'cancelado';

export interface Transaction {
  id: string;
  user_id: string;
  usuario_nombre: string;
  items: CartItem[];
  total: number;
  metodo_pago?: string;
  receipt_id?: string | null;
  numero_pedido?: string | null;
  subtotal?: number;
  total_items?: number;
  status?: string | null;
  comprobante_path?: string | null;
  motivo_rechazo?: string | null;
  comprobante_en?: string | null;
  confirmado_por?: string | null;
  confirmado_en?: string | null;
  created_at: string;
  profiles?: {
    carnet: string;
    name: string;
    role: string;
  };
}

/** Las ventas antiguas no tenían estado: se consideran completadas. */
export const estadoDe = (t: Pick<Transaction, 'status'>): EstadoPedido => {
  const s = (t.status ?? 'completado').toLowerCase();
  if (s === 'pendiente' || s === 'rechazado' || s === 'cancelado') return s;
  return 'completado';
};

interface TransactionContextType {
  /** Efectivo: compra inmediata. QR: solicitud pendiente hasta que el administrador la apruebe. */
  crearPedido: (items: CartItem[], metodo: string) => Promise<Transaction>;
  /** Cliente: sube la foto del comprobante de una solicitud QR pendiente (no confirma el pago). */
  adjuntarComprobante: (id: string, uriImagen: string) => Promise<Transaction>;
  /** Solo administrador: aprueba, descuenta stock y genera el recibo. */
  confirmarPedido: (id: string) => Promise<Transaction>;
  /** Solo administrador: rechaza el pedido (con motivo opcional). */
  rechazarPedido: (id: string, motivo?: string) => Promise<Transaction>;
  /** Cliente: cancela su propio pedido mientras siga pendiente. */
  cancelarPedido: (id: string) => Promise<Transaction>;
  obtenerTodasTransacciones: () => Transaction[];
  obtenerTransaccionesUsuario: (userId: string) => Transaction[];
  /** Pedidos esperando confirmación (el administrador ve todos; el cliente, los suyos). */
  pedidosPendientes: Transaction[];
  recargarTransacciones: () => Promise<void>;
  isLoading: boolean;
}

export const TransactionContext = createContext<TransactionContextType | undefined>(undefined);

const SELECT_CON_PERFIL = `
  *,
  profiles:user_id (
    carnet,
    name,
    role
  )
`;

/** Traduce los errores técnicos de Supabase a mensajes claros. */
const errorLegible = (error: { code?: string; message?: string }, funcion: string): Error => {
  if (error.code === 'PGRST202' || /could not find the function/i.test(error.message ?? '')) {
    return new Error(
      `Falta configurar la base de datos (función ${funcion}). Ejecuta supabase/pedidos.sql en el SQL Editor de Supabase.`
    );
  }
  return new Error(error.message || 'Ocurrió un error inesperado.');
};

export const TransactionProvider = ({ children }: { children: React.ReactNode }) => {
  const { user, isAdmin } = useAuth();
  const userId = user?.id ?? null;

  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  // Último estado conocido de cada transacción (para detectar cambios hechos por el administrador).
  const estadosRef = useRef<Map<string, EstadoPedido>>(new Map());
  useEffect(() => {
    estadosRef.current = new Map(transactions.map((t) => [t.id, estadoDe(t)]));
  }, [transactions]);

  const fetchTransactions = useCallback(async () => {
    if (!userId) return;
    setIsLoading(true);

    let consulta = supabase
      .from('transactions')
      .select(SELECT_CON_PERFIL)
      .order('created_at', { ascending: false });

    // El cliente solo ve sus compras (además de la protección RLS en el servidor).
    if (!isAdmin) consulta = consulta.eq('user_id', userId);

    const { data, error } = await consulta;
    if (error) console.warn('Error al cargar transacciones:', error.message);
    else setTransactions((data ?? []) as unknown as Transaction[]);

    setIsLoading(false);
  }, [userId, isAdmin]);

  /** Inserta o reemplaza una fila en la lista local (la más nueva primero). */
  const guardarLocal = useCallback((fila: Transaction) => {
    setTransactions((prev) => {
      const existe = prev.some((t) => t.id === fila.id);
      if (existe) {
        return prev.map((t) => (t.id === fila.id ? { ...t, ...fila, profiles: fila.profiles ?? t.profiles } : t));
      }
      return [fila, ...prev];
    });
  }, []);

  // Cargar al iniciar sesión y mantener actualizado en tiempo real (altas y cambios de estado).
  useEffect(() => {
    if (!userId) {
      setTransactions([]);
      return;
    }

    // Las solicitudes QR abandonadas (24 h) se cancelan solas; luego se carga la lista.
    supabase
      .rpc('expirar_pedidos_pendientes')
      .then(() => fetchTransactions(), () => fetchTransactions());

    const alcambiar = async (payload: { new: unknown }) => {
      const fila = payload.new as { id: string; user_id: string };
      if (!isAdmin && fila.user_id !== userId) return;

      // El evento no trae el perfil del cliente (carnet), así que volvemos a pedir la fila completa.
      const { data } = await supabase
        .from('transactions')
        .select(SELECT_CON_PERFIL)
        .eq('id', fila.id)
        .maybeSingle();

      if (data) {
        const nueva = data as unknown as Transaction;

        // Avisa al cliente cuando el administrador atiende su solicitud QR.
        const antes = estadosRef.current.get(nueva.id);
        if (!isAdmin && antes === 'pendiente') {
          const ahora = estadoDe(nueva);
          const ref = nueva.numero_pedido ?? '';
          if (ahora === 'completado') {
            Alert.alert('Pago aprobado ✔', `Tu solicitud ${ref} fue aprobada. Ya puedes ver tu recibo.`);
          } else if (ahora === 'rechazado') {
            Alert.alert(
              'Solicitud rechazada',
              `Tu solicitud ${ref} fue rechazada.${nueva.motivo_rechazo ? `\nMotivo: ${nueva.motivo_rechazo}` : ''}`
            );
          }
        }
        guardarLocal(nueva);
      }
    };

    const channel = supabase
      .channel(`transactions-${userId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'transactions' }, alcambiar)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'transactions' }, alcambiar)
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [userId, isAdmin, fetchTransactions, guardarLocal]);

  const llamar = useCallback(
    async (funcion: string, args: Record<string, unknown>): Promise<Transaction> => {
      const { data, error } = await supabase.rpc(funcion, args);
      if (error) throw errorLegible(error, funcion);

      const fila = data as unknown as Transaction;
      // Mantiene el perfil (carnet) que ya teníamos o el del propio usuario.
      guardarLocal(fila);
      return fila;
    },
    [guardarLocal]
  );

  const crearPedido = useCallback(
    async (items: CartItem[], metodo: string) => {
      if (!user) throw new Error('Debes iniciar sesión para comprar.');
      if (items.length === 0) throw new Error('El carrito está vacío.');
      return llamar('crear_pedido', {
        p_items: items.map((i) => ({ producto_id: i.producto.id, cantidad: i.cantidad })),
        p_metodo: metodo,
      });
    },
    [user, llamar]
  );

  const adjuntarComprobante = useCallback(
    async (id: string, uriImagen: string) => {
      if (!userId) throw new Error('Debes iniciar sesión.');
      const ruta = await subirComprobante(userId, id, uriImagen);
      return llamar('adjuntar_comprobante', { p_id: id, p_path: ruta });
    },
    [userId, llamar]
  );

  const confirmarPedido = useCallback((id: string) => llamar('confirmar_pedido', { p_id: id }), [llamar]);

  const rechazarPedido = useCallback(
    (id: string, motivo?: string) =>
      llamar('rechazar_pedido', { p_id: id, p_motivo: motivo?.trim() || null }),
    [llamar]
  );

  const cancelarPedido = useCallback((id: string) => llamar('cancelar_pedido', { p_id: id }), [llamar]);

  const obtenerTodasTransacciones = useCallback(() => transactions, [transactions]);

  const obtenerTransaccionesUsuario = useCallback(
    (id: string) => transactions.filter((t) => t.user_id === id),
    [transactions]
  );

  const pedidosPendientes = useMemo(
    () =>
      transactions
        .filter((t) => estadoDe(t) === 'pendiente')
        // El más antiguo primero: se atiende en orden de llegada.
        .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()),
    [transactions]
  );

  const value = useMemo<TransactionContextType>(
    () => ({
      crearPedido,
      adjuntarComprobante,
      confirmarPedido,
      rechazarPedido,
      cancelarPedido,
      obtenerTodasTransacciones,
      obtenerTransaccionesUsuario,
      pedidosPendientes,
      recargarTransacciones: fetchTransactions,
      isLoading,
    }),
    [
      crearPedido,
      adjuntarComprobante,
      confirmarPedido,
      rechazarPedido,
      cancelarPedido,
      obtenerTodasTransacciones,
      obtenerTransaccionesUsuario,
      pedidosPendientes,
      fetchTransactions,
      isLoading,
    ]
  );

  return <TransactionContext.Provider value={value}>{children}</TransactionContext.Provider>;
};

export const useTransactions = () => {
  const ctx = useContext(TransactionContext);
  if (!ctx) throw new Error('useTransactions must be used within TransactionProvider');
  return ctx;
};
