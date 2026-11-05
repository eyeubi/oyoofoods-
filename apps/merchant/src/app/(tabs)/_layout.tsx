import type { ColorValue } from 'react-native';
import { Redirect, router, Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '@oyoo/theme';
import { NotificationBell, useT } from '@oyoo/ui';
import { useMerchant } from '@/state/merchant';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

const icon =
  (name: IconName) =>
  ({ color, size }: { color: ColorValue; size: number }) => (
    <Ionicons name={name} color={color as string} size={size} />
  );

export default function TabsLayout() {
  const { store } = useMerchant();
  const t = useT();
  if (!store) return <Redirect href="/register-store" />;
  return (
    <Tabs
      screenOptions={{
        headerTintColor: theme.colors.primaryPressed,
        headerTitleStyle: { color: theme.colors.text },
        tabBarActiveTintColor: theme.colors.primary,
        tabBarInactiveTintColor: theme.colors.textMuted,
        headerRight: () => (
          <NotificationBell app="merchant" onPress={() => router.push('/notifications')} />
        ),
      }}
    >
      <Tabs.Screen
        name="index"
        options={{ title: t('tabs.orders'), tabBarIcon: icon('receipt-outline') }}
      />
      <Tabs.Screen
        name="menu"
        options={{ title: t('tabs.menu'), tabBarIcon: icon('restaurant-outline') }}
      />
      <Tabs.Screen
        name="store"
        options={{ title: t('tabs.store'), tabBarIcon: icon('storefront-outline') }}
      />
      <Tabs.Screen
        name="sales"
        options={{ title: t('tabs.sales'), tabBarIcon: icon('stats-chart-outline') }}
      />
    </Tabs>
  );
}
