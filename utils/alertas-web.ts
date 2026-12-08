// En la web, `Alert.alert` de React Native no muestra nada (es una función vacía), por lo que
// avisos y confirmaciones ("¿Eliminar producto?", errores de compra...) no aparecían en Vercel.
// Este archivo lo reemplaza SOLO en web con los cuadros nativos del navegador (alert/confirm).
// En Android e iOS no hace nada. Se importa una vez en app/_layout.tsx.

import { Alert, Platform } from 'react-native';

if (Platform.OS === 'web' && typeof window !== 'undefined') {
  Alert.alert = (titulo, mensaje, botones) => {
    const texto = [titulo, mensaje].filter(Boolean).join('\n\n');

    // Sin botones, o uno solo: simple aviso.
    if (!botones || botones.length <= 1) {
      window.alert(texto);
      botones?.[0]?.onPress?.();
      return;
    }

    // Con varios botones: "Aceptar" ejecuta la acción principal (el que no es "cancel").
    const cancelar = botones.find((b) => b.style === 'cancel');
    const accion = botones.find((b) => b.style !== 'cancel') ?? botones[botones.length - 1];

    if (window.confirm(texto)) accion.onPress?.();
    else cancelar?.onPress?.();
  };
}
