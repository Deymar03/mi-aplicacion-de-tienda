// Panel del administrador: solicitudes de pago (QR) esperando aprobación.
// Aprobar = descuenta stock y genera el recibo; Rechazar = no toca el stock y guarda el motivo.
// Ambas acciones se ejecutan en PostgreSQL (confirmar_pedido / rechazar_pedido).

import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Colors } from '@/constants/theme';
import { Transaction, useTransactions } from '@/context/TransactionContext';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { avisar, confirmar } from '@/utils/avisos';
import { mensajeDeError } from '@/utils/errores';
import { formatBs, formatFecha } from '@/utils/formato';
import { urlComprobante } from '@/utils/comprobantes';

/** Foto del comprobante (bucket privado → URL firmada temporal). */
function Comprobante({ ruta, onAbrir }: { ruta: string; onAbrir: (url: string) => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);

  useEffect(() => {
    let vivo = true;
    setCargando(true);
    urlComprobante(ruta).then((u) => {
      if (vivo) {
        setUrl(u);
        setCargando(false);
      }
    });
    return () => {
      vivo = false;
    };
  }, [ruta]);

  if (cargando) return <ActivityIndicator style={{ marginVertical: 12 }} />;
  if (!url) return <ThemedText style={{ marginVertical: 8 }}>No se pudo cargar el comprobante.</ThemedText>;

  return (
    <TouchableOpacity onPress={() => onAbrir(url)} activeOpacity={0.85}>
      <Image source={{ uri: url }} style={styles.comprobante} resizeMode="contain" />
      <ThemedText style={styles.tocar}>Toca la imagen para ampliarla</ThemedText>
    </TouchableOpacity>
  );
}

export function PedidosAdmin() {
  const colors = Colors[useColorScheme() ?? 'light'];
  const { pedidosPendientes, confirmarPedido, rechazarPedido } = useTransactions();

  const [procesando, setProcesando] = useState<string | null>(null);
  const [rechazando, setRechazando] = useState<Transaction | null>(null);
  const [motivo, setMotivo] = useState('');
  const [imagenGrande, setImagenGrande] = useState<string | null>(null);

  const aprobar = async (p: Transaction) => {
    const ok = await confirmar(
      'Aprobar transferencia',
      `¿Confirmas que recibiste el pago (${p.metodo_pago}) de ${formatBs(p.total)} de ${p.usuario_nombre}?\n\nSe descontará el stock y se generará el recibo.`,
      'Aprobar'
    );
    if (!ok) return;

    setProcesando(p.id);
    try {
      const tx = await confirmarPedido(p.id);
      avisar('Solicitud aprobada', `Recibo generado: ${tx.receipt_id ?? ''}`);
    } catch (error) {
      avisar('No se pudo aprobar', mensajeDeError(error));
    } finally {
      setProcesando(null);
    }
  };

  const confirmarRechazo = async () => {
    if (!rechazando) return;
    const pedido = rechazando;
    setProcesando(pedido.id);
    try {
      await rechazarPedido(pedido.id, motivo);
      setRechazando(null);
      setMotivo('');
    } catch (error) {
      avisar('No se pudo rechazar', mensajeDeError(error));
    } finally {
      setProcesando(null);
    }
  };

  return (
    <View style={[styles.caja, { borderColor: colors.border, backgroundColor: colors.card }]}>
      <ThemedText style={styles.titulo}>
        Pedidos por aprobar ({pedidosPendientes.length})
      </ThemedText>

      {pedidosPendientes.length === 0 ? (
        <ThemedText style={{ color: colors.secondaryText }}>
          No hay solicitudes pendientes. Cuando un cliente compre (efectivo o QR) aparecerá aquí.
        </ThemedText>
      ) : (
        pedidosPendientes.map((p) => {
          const sinComprobante = p.metodo_pago === 'QR' && !p.comprobante_path;
          const ocupado = procesando === p.id;

          return (
            <View key={p.id} style={[styles.pedido, { borderColor: colors.border }]}>
              <View style={styles.fila}>
                <ThemedText style={styles.negrita}>{p.numero_pedido ?? 'Solicitud'}</ThemedText>
                <View style={[styles.estado, { backgroundColor: colors.actionInfo }]}>
                  <ThemedText style={{ color: colors.actionText, fontSize: 12 }}>En espera</ThemedText>
                </View>
              </View>

              <ThemedText style={{ color: colors.secondaryText }}>
                Recibo: aún no se genera (se emite al aprobar)
              </ThemedText>
              <ThemedText>
                Cliente: {p.usuario_nombre} · Carnet: {p.profiles?.carnet || 'N/A'}
              </ThemedText>
              <ThemedText style={{ color: colors.secondaryText }}>
                Solicitada: {formatFecha(p.created_at)}
              </ThemedText>
              <ThemedText>Método: {p.metodo_pago}</ThemedText>

              <View style={styles.items}>
                {p.items?.map((item, i) => (
                  <ThemedText key={i} style={{ fontSize: 13 }}>
                    • {item.producto?.nombre} — {item.cantidad} × {formatBs(item.precioUnitario)} ={' '}
                    {formatBs(item.cantidad * item.precioUnitario)}
                  </ThemedText>
                ))}
              </View>

              <ThemedText style={[styles.total, { color: colors.price }]}>
                Total: {formatBs(p.total)}
              </ThemedText>

              {p.comprobante_path ? (
                <Comprobante ruta={p.comprobante_path} onAbrir={setImagenGrande} />
              ) : p.metodo_pago === 'QR' ? (
                <ThemedText style={{ color: colors.stockLow, marginVertical: 6 }}>
                  El cliente todavía no adjuntó el comprobante: no se puede aprobar.
                </ThemedText>
              ) : (
                <ThemedText style={{ color: colors.secondaryText, marginVertical: 6 }}>
                  Pago en efectivo: aprueba cuando hayas recibido el dinero.
                </ThemedText>
              )}

              <View style={styles.fila}>
                <TouchableOpacity
                  style={[
                    styles.btn,
                    { backgroundColor: colors.actionSuccess, opacity: sinComprobante || ocupado ? 0.5 : 1 },
                  ]}
                  disabled={sinComprobante || ocupado}
                  onPress={() => aprobar(p)}
                >
                  <ThemedText style={{ color: colors.actionText }}>
                    {ocupado ? 'Procesando…' : 'Aprobar'}
                  </ThemedText>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.btn, { backgroundColor: colors.actionDanger, opacity: ocupado ? 0.5 : 1 }]}
                  disabled={ocupado}
                  onPress={() => {
                    setMotivo('');
                    setRechazando(p);
                  }}
                >
                  <ThemedText style={{ color: colors.actionText }}>Rechazar</ThemedText>
                </TouchableOpacity>
              </View>
            </View>
          );
        })
      )}

      {/* Motivo del rechazo */}
      <Modal visible={!!rechazando} transparent animationType="fade" onRequestClose={() => setRechazando(null)}>
        <View style={styles.overlay}>
          <View style={[styles.modal, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <ThemedText style={styles.titulo}>Rechazar solicitud</ThemedText>
            <ThemedText style={{ marginBottom: 8 }}>
              {rechazando?.numero_pedido} · {formatBs(rechazando?.total)}. No se descontará stock.
            </ThemedText>
            <TextInput
              value={motivo}
              onChangeText={setMotivo}
              placeholder="Motivo (ej. el monto no coincide)"
              placeholderTextColor={colors.mutedText}
              style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.input }]}
              multiline
            />
            <View style={styles.fila}>
              <TouchableOpacity
                style={[styles.btn, { backgroundColor: colors.actionDanger }]}
                onPress={confirmarRechazo}
                disabled={!!procesando}
              >
                <ThemedText style={{ color: colors.actionText }}>Confirmar rechazo</ThemedText>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.btn, { backgroundColor: colors.buttonSecondary }]}
                onPress={() => setRechazando(null)}
              >
                <ThemedText style={{ color: colors.text }}>Volver</ThemedText>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Comprobante ampliado */}
      <Modal visible={!!imagenGrande} transparent animationType="fade" onRequestClose={() => setImagenGrande(null)}>
        <TouchableOpacity style={styles.overlay} activeOpacity={1} onPress={() => setImagenGrande(null)}>
          {imagenGrande ? (
            <Image source={{ uri: imagenGrande }} style={styles.grande} resizeMode="contain" />
          ) : null}
          <ThemedText style={{ color: '#fff', marginTop: 10 }}>Toca para cerrar</ThemedText>
        </TouchableOpacity>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  caja: { borderWidth: 1, borderRadius: 12, padding: 12, marginBottom: 16, gap: 10 },
  titulo: { fontSize: 16, fontWeight: '700' },
  pedido: { borderWidth: 1, borderRadius: 10, padding: 10, gap: 4 },
  fila: { flexDirection: 'row', gap: 10, alignItems: 'center', justifyContent: 'space-between' },
  negrita: { fontWeight: '700' },
  estado: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
  items: { marginVertical: 4, gap: 2 },
  total: { fontWeight: '700', fontSize: 16 },
  comprobante: { width: '100%', height: 220, borderRadius: 8, backgroundColor: '#F3F4F6' },
  tocar: { fontSize: 11, textAlign: 'center', marginTop: 2, opacity: 0.7 },
  btn: { flex: 1, minHeight: 42, borderRadius: 8, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.75)', alignItems: 'center', justifyContent: 'center', padding: 16 },
  modal: { width: '100%', maxWidth: 420, borderRadius: 14, borderWidth: 1, padding: 16, gap: 8 },
  input: { borderWidth: 1, borderRadius: 8, padding: 10, minHeight: 70, textAlignVertical: 'top' },
  grande: { width: '100%', height: '85%' },
});
