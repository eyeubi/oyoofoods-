import { useEffect } from 'react';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { ensureCustomerRole } from '@oyoo/api-client';
import { theme } from '@oyoo/theme';
import { AccessGate, AuthProvider, ConfigErrorScreen, useAuth } from '@oyoo/ui';
import { publicEnv } from '@/lib/env';
import { AppStateProvider, useAppState } from '@/state/app';
import { CartProvider } from '@/state/cart';

void SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  if (!publicEnv.ok) {
    void SplashScreen.hideAsync();
    return <ConfigErrorScreen missing={publicEnv.missing} />;
  }
  return (
    <AuthProvider env={publicEnv.env}>
      <AppStateProvider>
        <CartProvider>
          <StatusBar style="dark" />
          <RootNavigator />
        </CartProvider>
      </AppStateProvider>
    </AuthProvider>
  );
}

function RootNavigator() {
  const { status, client } = useAuth();
  const { ready, onboarded } = useAppState();
  const loading = status === 'loading' || !ready;

  useEffect(() => {
    if (!loading) void SplashScreen.hideAsync();
  }, [loading]);

  if (loading) return null; // Splash screen stays visible.

  const signedIn = status === 'signedIn';
  const stack = (
    <Stack
      screenOptions={{
        headerTintColor: theme.colors.primaryPressed,
        headerTitleStyle: { color: theme.colors.text },
        headerStyle: { backgroundColor: theme.colors.surface },
        contentStyle: { backgroundColor: theme.colors.background },
        headerBackButtonDisplayMode: 'minimal',
      }}
    >
      <Stack.Protected guard={!onboarded}>
        <Stack.Screen name="welcome" options={{ headerShown: false }} />
      </Stack.Protected>

      {/* Browsing is open to guests. */}
      <Stack.Protected guard={onboarded}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="store/[id]" options={{ title: '' }} />
        <Stack.Screen
          name="product/[id]"
          options={{ presentation: 'modal', title: 'Add to order' }}
        />
        <Stack.Screen name="cart" options={{ title: 'Your cart' }} />
      </Stack.Protected>

      {/* Ordering and personal data require an account. */}
      <Stack.Protected guard={onboarded && signedIn} redirectTo="/sign-in">
        <Stack.Screen name="checkout" options={{ title: 'Checkout' }} />
        <Stack.Screen name="orders/[id]" options={{ title: 'Order' }} />
        <Stack.Screen name="addresses/index" options={{ title: 'Delivery addresses' }} />
        <Stack.Screen name="addresses/new" options={{ title: 'New address' }} />
      </Stack.Protected>

      <Stack.Protected guard={onboarded && !signedIn}>
        <Stack.Screen name="(auth)" options={{ headerShown: false }} />
      </Stack.Protected>
    </Stack>
  );

  if (!signedIn) return stack;
  return (
    <AccessGate
      role="customer"
      onMissingRole={{
        label: 'Use this account to order food',
        run: async () => {
          await ensureCustomerRole(client);
        },
      }}
    >
      {stack}
    </AccessGate>
  );
}
