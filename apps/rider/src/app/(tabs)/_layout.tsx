import type { ColorValue } from 'react-native';
import { router, Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '@oyoo/theme';
import { NotificationBell, useT } from '@oyoo/ui';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

const icon =
  (name: IconName) =>
  ({ color, size }: { color: ColorValue; size: number }) => (
    <Ionicons name={name} color={color as string} size={size} />
  );

export default function TabsLayout() {
  const t = useT();
  return (
    <Tabs
      screenOptions={{
        headerTintColor: theme.colors.primaryPressed,
        headerTitleStyle: { color: theme.colors.text },
        tabBarActiveTintColor: theme.colors.primary,
        tabBarInactiveTintColor: theme.colors.textMuted,
        headerRight: () => (
          <NotificationBell app="rider" onPress={() => router.push('/notifications')} />
        ),
      }}
    >
      <Tabs.Screen
        name="index"
        options={{ title: t('tabs.deliveries'), tabBarIcon: icon('bicycle-outline') }}
      />
      <Tabs.Screen
        name="earnings"
        options={{ title: t('tabs.earnings'), tabBarIcon: icon('wallet-outline') }}
      />
      <Tabs.Screen
        name="account"
        options={{ title: t('tabs.account'), tabBarIcon: icon('person-circle-outline') }}
      />
    </Tabs>
  );
}
