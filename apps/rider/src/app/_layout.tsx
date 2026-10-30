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
  AuthProvider,
  ConfigErrorScreen,
  useAuth,
  usePushNotifications,
} from '@oyoo/ui';
import { publicEnv } from '@/lib/env';
import { RiderProvider, useRider } from '@/state/rider';

void SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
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
        </RiderProvider>
      </ErrorReporter>
    </AuthProvider>
  );
}

function RootNavigator() {
  const { status } = useAuth();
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
      router.navigate('/');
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
        <Stack.Screen name="delivery" options={{ title: 'Delivery' }} />
        <Stack.Screen name="notifications" options={{ title: 'Notifications' }} />
      </Stack.Protected>
      <Stack.Protected guard={signedIn && !approved} redirectTo={signedIn ? '/' : '/sign-in'}>
        <Stack.Screen name="onboarding" options={{ headerShown: false }} />
      </Stack.Protected>
      <Stack.Protected guard={signedIn} redirectTo="/sign-in">
        <Stack.Screen name="vehicle" options={{ title: 'Vehicle details' }} />
        <Stack.Screen name="documents" options={{ title: 'Documents' }} />
        <Stack.Screen name="support/index" options={{ title: 'Help & support' }} />
        <Stack.Screen name="support/new" options={{ title: 'Contact support' }} />
        <Stack.Screen name="support/[id]" options={{ title: 'Support' }} />
        <Stack.Screen name="account-delete" options={{ title: 'Delete account' }} />
      </Stack.Protected>
      <Stack.Protected guard={!signedIn}>
        <Stack.Screen name="(auth)" options={{ headerShown: false }} />
      </Stack.Protected>
    </Stack>
  );

  if (!signedIn) return stack;
  return <AccessGate role="rider">{stack}</AccessGate>;
}
