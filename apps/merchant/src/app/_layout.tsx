import { useEffect } from 'react';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { AuthProvider, ConfigErrorScreen, useAuth } from '@oyoo/ui';
import { publicEnv } from '@/lib/env';

void SplashScreen.preventAutoHideAsync();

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
    if (status !== 'loading') void SplashScreen.hideAsync();
  }, [status]);

  if (status === 'loading') return null; // Splash screen stays visible.

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Protected guard={status === 'signedIn'} redirectTo="/sign-in">
        <Stack.Screen name="(app)" />
      </Stack.Protected>
      <Stack.Protected guard={status === 'signedOut'}>
        <Stack.Screen name="(auth)" />
      </Stack.Protected>
    </Stack>
  );
}
