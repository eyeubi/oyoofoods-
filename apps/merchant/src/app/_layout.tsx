import { useEffect } from 'react';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { theme } from '@oyoo/theme';
import { AccessGate, AuthProvider, ConfigErrorScreen, ErrorState, useAuth } from '@oyoo/ui';
import { publicEnv } from '@/lib/env';
import { MerchantProvider, useMerchant } from '@/state/merchant';

void SplashScreen.preventAutoHideAsync();

const screenOptions = {
  headerTintColor: theme.colors.primaryPressed,
  headerTitleStyle: { color: theme.colors.text },
  headerStyle: { backgroundColor: theme.colors.surface },
  contentStyle: { backgroundColor: theme.colors.background },
  headerBackButtonDisplayMode: 'minimal' as const,
};

export default function RootLayout() {
  if (!publicEnv.ok) {
    void SplashScreen.hideAsync();
    return <ConfigErrorScreen missing={publicEnv.missing} />;
  }
  return (
    <AuthProvider env={publicEnv.env}>
      <StatusBar style="dark" />
      <RootNavigator />
    </AuthProvider>
  );
}

function RootNavigator() {
  const { status } = useAuth();

  useEffect(() => {
    if (status === 'signedOut') void SplashScreen.hideAsync();
  }, [status]);

  if (status === 'loading') return null;
  if (status === 'signedOut') {
    return (
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(auth)" />
      </Stack>
    );
  }
  return (
    <AccessGate role="merchant">
      <MerchantProvider>
        <MerchantNavigator />
      </MerchantProvider>
    </AccessGate>
  );
}

function MerchantNavigator() {
  const { loading, error, stores, refresh } = useMerchant();

  useEffect(() => {
    if (!loading) void SplashScreen.hideAsync();
  }, [loading]);

  if (loading) return null;
  if (error && !stores.length) return <ErrorState message={error} onRetry={refresh} />;
  const hasStore = stores.length > 0;

  return (
    <Stack screenOptions={screenOptions}>
      <Stack.Protected guard={hasStore}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="orders/[id]" options={{ title: 'Order' }} />
        <Stack.Screen name="menu/product" options={{ title: 'Menu item', presentation: 'modal' }} />
        <Stack.Screen name="menu/categories" options={{ title: 'Menu categories' }} />
        <Stack.Screen name="store/hours" options={{ title: 'Opening hours' }} />
        <Stack.Screen name="store/documents" options={{ title: 'Business documents' }} />
      </Stack.Protected>
      <Stack.Screen
        name="register-store"
        options={{ title: 'Register your store', headerShown: hasStore }}
      />
    </Stack>
  );
}
