// Registers the background location task at startup (the OS may launch the app headless for it).
import '@/lib/backgroundLocation';
import { useEffect } from 'react';
import { router, Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { theme } from '@oyoo/theme';
import {
  AccessGate,
  ErrorReporter,
  OfflineBanner,
  AuthProvider,
  ConfigErrorScreen,
  I18nProvider,
  useAuth,
  usePushNotifications,
  useT,
} from '@oyoo/ui';
import { EN } from '@/i18n/en';
import { UR } from '@/i18n/ur';
import { publicEnv } from '@/lib/env';
import { RiderProvider, useRider } from '@/state/rider';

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
      <ErrorReporter app="rider">
        <RiderProvider>
          <StatusBar style="dark" />
          <RootNavigator />
          <OfflineBanner />
        </RiderProvider>
      </ErrorReporter>
    </AuthProvider>
  );
}

function RootNavigator() {
  const { status } = useAuth();
  const t = useT();
  const { approved, refreshWork } = useRider();
  // Offer and cancellation alerts open the Deliveries tab, which re-reads the latest state.
  usePushNotifications({
    app: 'rider',
    onOpen: (data) => {
      if (typeof data.ticket_id === 'string') {
        router.push({ pathname: '/support/[id]', params: { id: data.ticket_id } });
        return;
      }
      void refreshWork();
      if (data.type === 'delivery.message' && typeof data.order_id === 'string') {
        router.push({ pathname: '/chat/[id]', params: { id: data.order_id } });
        return;
      }
      // A tip opens the earnings it was added to.
      router.navigate(data.type === 'rider.tip' ? '/earnings' : '/');
    },
  });

  useEffect(() => {
    if (status !== 'loading') void SplashScreen.hideAsync();
  }, [status]);

  if (status === 'loading') return null; // Splash screen stays visible.

  const signedIn = status === 'signedIn';

  // Every route is declared and gated (Expo Router renders undeclared route files too).
  // Approved riders get the delivery tabs; everyone else signed in gets onboarding.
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
        guard={signedIn && approved}
        redirectTo={signedIn ? '/onboarding' : '/sign-in'}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="delivery" options={{ title: t('nav.delivery') }} />
        <Stack.Screen name="chat/[id]" options={{ title: t('nav.chat') }} />
        <Stack.Screen name="notifications" options={{ title: t('nav.notifications') }} />
      </Stack.Protected>
      <Stack.Protected guard={signedIn && !approved} redirectTo={signedIn ? '/' : '/sign-in'}>
        <Stack.Screen name="onboarding" options={{ headerShown: false }} />
      </Stack.Protected>
      <Stack.Protected guard={signedIn} redirectTo="/sign-in">
        <Stack.Screen name="vehicle" options={{ title: t('nav.vehicle') }} />
        <Stack.Screen name="documents" options={{ title: t('nav.documents') }} />
        <Stack.Screen name="support/index" options={{ title: t('nav.support') }} />
        <Stack.Screen name="support/new" options={{ title: t('nav.contactSupport') }} />
        <Stack.Screen name="support/[id]" options={{ title: t('nav.supportThread') }} />
        <Stack.Screen name="account-delete" options={{ title: t('nav.deleteAccount') }} />
      </Stack.Protected>
      <Stack.Protected guard={!signedIn}>
        <Stack.Screen name="(auth)" options={{ headerShown: false }} />
      </Stack.Protected>
    </Stack>
  );

  if (!signedIn) return stack;
  return <AccessGate role="rider">{stack}</AccessGate>;
}
