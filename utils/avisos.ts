// Avisos y confirmaciones que funcionan igual en web, Android e iOS.
// En la versión web (Vercel) `Alert.alert` de React Native NO muestra nada, así que se usa
// `window.alert` / `window.confirm`.

import { Alert, Platform } from 'react-native';

/** Muestra un mensaje al usuario. */
export const avisar = (titulo: string, mensaje?: string) => {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined') window.alert(mensaje ? `${titulo}\n\n${mensaje}` : titulo);
    return;
  }
  Alert.alert(titulo, mensaje);
};

/** Pide confirmación. Devuelve true si el usuario acepta. */
export const confirmar = (
  titulo: string,
  mensaje: string,
  textoAceptar = 'Aceptar'
): Promise<boolean> => {
  if (Platform.OS === 'web') {
    return Promise.resolve(typeof window !== 'undefined' && window.confirm(`${titulo}\n\n${mensaje}`));
  }
  return new Promise((resolve) => {
    Alert.alert(
      titulo,
      mensaje,
      [
        { text: 'Cancelar', style: 'cancel', onPress: () => resolve(false) },
        { text: textoAceptar, onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) }
    );
  });
};
