// Tamaños proporcionales al ancho de la pantalla (solo en la versión web).
// En el celular nativo (Expo Go / APK) todo se queda igual que antes.

import { Platform, useWindowDimensions } from 'react-native';

/** Factor de escala para textos y controles: celulares pequeños 0.85, tablets 0.92, PC 1. */
export function useEscala(): number {
  const { width } = useWindowDimensions();
  if (Platform.OS !== 'web') return 1;
  if (width <= 480) return 0.85;
  if (width <= 768) return 0.92;
  return 1;
}

/** Ancho (en %) de cada tarjeta de producto según el ancho disponible. */
export function useAnchoTarjeta(): `${number}%` {
  const { width } = useWindowDimensions();
  if (width < 600) return '48%';
  if (width < 1000) return '31.5%';
  return '23.5%';
}

/** Ancho máximo del contenido en pantallas grandes (web): centra y evita que todo se estire. */
export const ANCHO_MAXIMO_WEB = 1100;
