import { useEffect } from 'react';
import { router, Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { ensureCustomerRole } from '@oyoo/api-client';
import { theme } from '@oyoo/theme';
import {
  AccessGate,
  ErrorReporter,
  OfflineBanner,
  AuthProvider,
  I18nProvider,
  useT,
  ConfigErrorScreen,
  useAuth,
  usePushNotifications,
} from '@oyoo/ui';
import { publicEnv } from '@/lib/env';
import { AppStateProvider, useAppState } from '@/state/app';
import { CartProvider } from '@/state/cart';
import { FavoritesProvider } from '@/state/favorites';
import { Welcome } from '@/components/Welcome';
import { EN } from '@/i18n/en';
import { UR } from '@/i18n/ur';

const DICTIONARIES = { en: EN, ur: UR };

void SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  if (!publicEnv.ok) {
    void SplashScreen.hideAsync();
    return <ConfigErrorScreen missing={publicEnv.missing} />;
  }
  return (
    <I18nProvider dictionaries={DICTIONARIES}>
      <AuthProvider env={publicEnv.env}>
        <ErrorReporter app="customer">
          <AppStateProvider>
            <CartProvider>
              <FavoritesProvider>
                <StatusBar style="dark" />
                <RootNavigator />
                <OfflineBanner />
              </FavoritesProvider>
            </CartProvider>
          </AppStateProvider>
        </ErrorReporter>
      </AuthProvider>
    </I18nProvider>
  );
}

function RootNavigator() {
  const { status, client } = useAuth();
  const { ready, onboarded } = useAppState();
  const t = useT();
  const loading = status === 'loading' || !ready;
  // Tapping an order notification opens that order.
  usePushNotifications({
    app: 'customer',
    onOpen: (data) => {
      if (typeof data.ticket_id === 'string') {
        router.push({ pathname: '/support/[id]', params: { id: data.ticket_id } });
        return;
      }
      if (data.type === 'order.message' && typeof data.order_id === 'string') {
        router.push({ pathname: '/chat/[id]', params: { id: data.order_id } });
        return;
      }
      if (typeof data.order_id === 'string') router.push(`/orders/${data.order_id}`);
    },
  });

  useEffect(() => {
    if (!loading) void SplashScreen.hideAsync();
  }, [loading]);

  if (loading) return null; // Splash screen stays visible.
  if (!onboarded) return <Welcome />;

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
      {/* Browsing is open to guests. */}
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="store/[id]" options={{ title: '' }} />
      <Stack.Screen name="browse/[kind]" options={{ title: '' }} />
      <Stack.Screen
        name="product/[id]"
        options={{ presentation: 'modal', title: t('nav.addToOrder') }}
      />
      <Stack.Screen name="cart" options={{ title: t('nav.cart') }} />

      {/* Ordering and personal data require an account. */}
      <Stack.Protected guard={signedIn} redirectTo="/sign-in">
        <Stack.Screen name="checkout" options={{ title: t('nav.checkout') }} />
        <Stack.Screen name="orders/[id]" options={{ title: t('nav.order') }} />
        <Stack.Screen name="orders/report" options={{ title: t('nav.reportProblem') }} />
        <Stack.Screen name="chat/[id]" options={{ title: t('nav.chat') }} />
        <Stack.Screen name="payment-result" options={{ headerShown: false }} />
        <Stack.Screen name="notifications" options={{ title: t('nav.notifications') }} />
        <Stack.Screen name="support/index" options={{ title: t('nav.support') }} />
        <Stack.Screen name="support/new" options={{ title: t('nav.contactSupport') }} />
        <Stack.Screen name="support/[id]" options={{ title: t('nav.supportChat') }} />
        <Stack.Screen name="account-delete" options={{ title: t('nav.deleteAccount') }} />
        <Stack.Screen name="addresses/index" options={{ title: t('nav.addresses') }} />
        <Stack.Screen name="addresses/new" options={{ title: t('nav.newAddress') }} />
      </Stack.Protected>

      <Stack.Protected guard={!signedIn}>
        <Stack.Screen name="(auth)" options={{ headerShown: false }} />
      </Stack.Protected>
    </Stack>
  );

  if (!signedIn) return stack;
  return (
    <AccessGate
      role="customer"
      onMissingRole={{
        label: t('gate.useForOrdering'),
        run: async () => {
          await ensureCustomerRole(client);
        },
      }}
    >
      {stack}
    </AccessGate>
  );
}
