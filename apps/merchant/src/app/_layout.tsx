import { useEffect } from 'react';
import { router, Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { acceptInvitation, listMyInvitations } from '@oyoo/api-client';
import { theme } from '@oyoo/theme';
import {
  AccessGate,
  ErrorReporter,
  OfflineBanner,
  AuthProvider,
  ConfigErrorScreen,
  ErrorState,
  I18nProvider,
  useAuth,
  usePushNotifications,
  useT,
} from '@oyoo/ui';
import { EN } from '@/i18n/en';
import { UR } from '@/i18n/ur';
import { publicEnv } from '@/lib/env';
import { MerchantProvider, useMerchant } from '@/state/merchant';

void SplashScreen.preventAutoHideAsync();

const DICTIONARIES = { en: EN, ur: UR };

export default function RootLayout() {
  return (
    <I18nProvider dictionaries={DICTIONARIES}>
      <AppRoot />
    </I18nProvider>
  );
}

function AppRoot() {
  if (!publicEnv.ok) {
    void SplashScreen.hideAsync();
    return <ConfigErrorScreen missing={publicEnv.missing} />;
  }
  return (
    <AuthProvider env={publicEnv.env}>
      <ErrorReporter app="merchant">
        <MerchantProvider>
          <StatusBar style="dark" />
          <RootNavigator />
          <OfflineBanner />
        </MerchantProvider>
      </ErrorReporter>
    </AuthProvider>
  );
}

function RootNavigator() {
  const { status, client } = useAuth();
  const t = useT();
  const { loading, error, stores, refresh } = useMerchant();
  const busy = status === 'loading' || (status === 'signedIn' && loading);
  // Tapping a new-order alert opens that order.
  usePushNotifications({
    app: 'merchant',
    onOpen: (data) => {
      if (typeof data.ticket_id === 'string') {
        router.push({ pathname: '/support/[id]', params: { id: data.ticket_id } });
        return;
      }
      if (typeof data.order_id === 'string') router.push(`/orders/${data.order_id}`);
    },
  });

  useEffect(() => {
    if (!busy) void SplashScreen.hideAsync();
  }, [busy]);

  if (busy) return null; // Splash screen stays visible.

  const signedIn = status === 'signedIn';
  const hasStore = stores.length > 0;

  // Every route is declared here and gated with Stack.Protected: Expo Router renders undeclared
  // route files too, so leaving screens out is not enough to keep them unreachable. Explicit
  // redirectTo targets avoid falling back to the bare "/(auth)" group URL, which has no index route.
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
      <Stack.Protected
        guard={signedIn && hasStore}
        redirectTo={signedIn ? '/register-store' : '/sign-in'}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="orders/[id]" options={{ title: t('nav.order') }} />
        <Stack.Screen name="notifications" options={{ title: t('notif.title') }} />
        <Stack.Screen name="store/team" options={{ title: t('nav.team') }} />
        <Stack.Screen name="store/reviews" options={{ title: t('nav.reviews') }} />
        <Stack.Screen
          name="menu/product"
          options={{ title: t('nav.menuItem'), presentation: 'modal' }}
        />
        <Stack.Screen
          name="menu/combo"
          options={{ title: t('nav.combo'), presentation: 'modal' }}
        />
        <Stack.Screen name="menu/categories" options={{ title: t('nav.categories') }} />
        <Stack.Screen name="store/hours" options={{ title: t('nav.hours') }} />
        <Stack.Screen name="store/documents" options={{ title: t('nav.documents') }} />
      </Stack.Protected>
      <Stack.Protected guard={signedIn} redirectTo="/sign-in">
        <Stack.Screen name="support/index" options={{ title: t('nav.support') }} />
        <Stack.Screen name="support/new" options={{ title: t('nav.contactSupport') }} />
        <Stack.Screen name="support/[id]" options={{ title: t('nav.supportThread') }} />
        <Stack.Screen name="account-delete" options={{ title: t('nav.deleteAccount') }} />
        <Stack.Screen
          name="register-store"
          options={{ title: t('nav.registerStore'), headerShown: hasStore }}
        />
      </Stack.Protected>
      <Stack.Protected guard={!signedIn}>
        <Stack.Screen name="(auth)" options={{ headerShown: false }} />
      </Stack.Protected>
    </Stack>
  );

  if (!signedIn) return stack;
  if (error && !hasStore) return <ErrorState message={error} onRetry={refresh} />;
  return (
    <AccessGate
      role="merchant"
      onMissingRole={{
        // A customer or rider invited to a restaurant team joins by accepting the invitation,
        // which adds the merchant role. Without an invitation nothing changes.
        label: t('nav.joinTeam'),
        run: async () => {
          const r = await listMyInvitations(client);
          if (r.ok) for (const i of r.data) await acceptInvitation(client, i.id);
          await refresh();
        },
      }}
    >
      {stack}
    </AccessGate>
  );
}
