// Comprobantes de transferencia QR: se guardan en el bucket PRIVADO `comprobantes` de Supabase Storage.
// Cada cliente solo puede subir dentro de su propia carpeta (<id-usuario>/...) y ver los suyos;
// el administrador puede ver todos (políticas en supabase/pedidos.sql).

import { supabase } from '@/supabase';

const BUCKET = 'comprobantes';
const TAMANO_MAXIMO = 8 * 1024 * 1024; // 8 MB

/** Sube la imagen del comprobante y devuelve su ruta dentro del bucket. */
export async function subirComprobante(userId: string, pedidoId: string, uri: string): Promise<string> {
  const respuesta = await fetch(uri);
  const buffer = await respuesta.arrayBuffer();

  if (buffer.byteLength > TAMANO_MAXIMO) {
    throw new Error('La imagen es demasiado pesada (máximo 8 MB).');
  }

  const extensionOriginal = (uri.split('?')[0].split('.').pop() ?? '').toLowerCase();
  const extension = ['jpg', 'jpeg', 'png', 'webp'].includes(extensionOriginal) ? extensionOriginal : 'jpg';
  const contentType =
    extension === 'png' ? 'image/png' : extension === 'webp' ? 'image/webp' : 'image/jpeg';

  // Un archivo nuevo por intento: los comprobantes ya subidos no se modifican (auditoría).
  const ruta = `${userId}/${pedidoId}-${Date.now()}.${extension}`;

  const { error } = await supabase.storage.from(BUCKET).upload(ruta, buffer, {
    contentType,
    upsert: false,
  });
  if (error) throw new Error(error.message);

  return ruta;
}

/** URL temporal (1 hora) para ver un comprobante privado. */
export async function urlComprobante(ruta: string): Promise<string | null> {
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(ruta, 3600);
  if (error) {
    console.warn('No se pudo firmar el comprobante:', error.message);
    return null;
  }
  return data.signedUrl;
}
