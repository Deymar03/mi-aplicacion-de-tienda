import { Platform, StyleSheet, Text, type TextProps, type TextStyle } from 'react-native';

import { useEscala } from '@/hooks/use-escala';

import { useThemeColor } from '@/hooks/use-theme-color';

export type ThemedTextProps = TextProps & {
  lightColor?: string;
  darkColor?: string;
  type?: 'default' | 'title' | 'defaultSemiBold' | 'subtitle' | 'link';
};

export function ThemedText({
  style,
  lightColor,
  darkColor,
  type = 'default',
  ...rest
}: ThemedTextProps) {
  const color = useThemeColor({ light: lightColor, dark: darkColor }, 'text');
  const linkColor = useThemeColor({}, 'primary');
  const escala = useEscala();

  const estilo = [
    { color },
    type === 'default' ? styles.default : undefined,
    type === 'title' ? styles.title : undefined,
    type === 'defaultSemiBold' ? styles.defaultSemiBold : undefined,
    type === 'subtitle' ? styles.subtitle : undefined,
    type === 'link' ? [styles.link, { color: linkColor }] : undefined,
    style,
  ];

  // Versión web en pantallas chicas: los textos se reducen en proporción al ancho.
  if (Platform.OS === 'web' && escala !== 1) {
        const plano = (StyleSheet.flatten(estilo) ?? {}) as TextStyle;
    return (
      <Text
        style={[
          plano,
          plano.fontSize ? { fontSize: Math.round(plano.fontSize * escala) } : undefined,
          plano.lineHeight ? { lineHeight: Math.round(plano.lineHeight * escala) } : undefined,
        ]}
        {...rest}
      />
    );
  }

  return <Text style={estilo} {...rest} />;
}


const styles = StyleSheet.create({
  default: {
    fontSize: 16,
    lineHeight: 24,
  },
  defaultSemiBold: {
    fontSize: 16,
    lineHeight: 24,
    fontWeight: '600',
  },
  title: {
    fontSize: 32,
    fontWeight: 'bold',
    lineHeight: 32,
  },
  subtitle: {
    fontSize: 20,
    fontWeight: 'bold',
  },
  link: {
    lineHeight: 30,
    fontSize: 16,
  },
});
