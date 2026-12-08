import { Tabs } from 'expo-router';
import React from 'react';
import { Platform, View } from 'react-native';

import { HapticTab } from '@/components/haptic-tab';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { Colors } from '@/constants/theme';
import { useAuth } from '@/context/AuthContext';
import { useCart } from '@/context/CartContext';
import { useTransactions } from '@/context/TransactionContext';
import { ANCHO_MAXIMO_WEB, useEscala } from '@/hooks/use-escala';
import { useColorScheme } from '@/hooks/use-color-scheme';

export default function TabLayout() {
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme];
  const { isAdmin } = useAuth();
  const { items } = useCart();
  const { pedidosPendientes } = useTransactions();
  const escala = useEscala();

  // Cantidad de productos en el carrito (solo para clientes).
  const cantidadCarrito = items.reduce((acc, item) => acc + item.cantidad, 0);

  // En la web, el contenido se centra con un ancho máximo para que no se estire en pantallas grandes.
  const envolver = (contenido: React.ReactElement) =>
    Platform.OS === 'web' ? (
      <View style={{ flex: 1, width: '100%', maxWidth: ANCHO_MAXIMO_WEB, alignSelf: 'center' }}>
        {contenido}
      </View>
    ) : (
      contenido
    );

  return envolver(
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarButton: HapticTab,
        tabBarActiveTintColor: colors.tint,
        tabBarInactiveTintColor: colors.tabIconDefault,
        tabBarShowLabel: true,
        tabBarStyle: {
          backgroundColor: colors.card,
          borderTopColor: colors.border,
          borderTopWidth: 1,
          paddingBottom: 5,
          paddingTop: 5,
          height: Math.round(65 * escala),
        },
        tabBarLabelStyle: {
          fontSize: Math.round(12 * escala),
          fontWeight: '600',
          marginTop: 5,
        },
      }}
    >
      {/* Los nombres deben coincidir con los archivos de app/(tabs)/ */}
      <Tabs.Screen
        name="productos"
        options={{
          title: isAdmin ? 'Inventario' : 'Productos',
          tabBarIcon: ({ color }) => (
            <IconSymbol size={Math.round(28 * escala)} name={isAdmin ? 'cube.box.fill' : 'magnifyingglass'} color={color} />
          ),
        }}
      />

      <Tabs.Screen
        name="ventas"
        options={{
          title: isAdmin ? 'Reportes' : 'Carrito',
          tabBarBadge: isAdmin
            ? pedidosPendientes.length > 0
              ? pedidosPendientes.length
              : undefined
            : cantidadCarrito > 0
              ? cantidadCarrito
              : undefined,
          tabBarIcon: ({ color }) => (
            <IconSymbol size={Math.round(28 * escala)} name={isAdmin ? 'chart.bar.fill' : 'cart.fill'} color={color} />
          ),
        }}
      />
    </Tabs>
  );
}
