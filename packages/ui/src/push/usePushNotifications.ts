import { useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { theme } from '@oyoo/theme';
import { registerPushToken } from '@oyoo/api-client';
import { useAuth } from '../auth/AuthProvider';
import { setCurrentPushToken } from './token';

export type PushStatus =
  | 'idle'
  | 'unsupported' // web or simulator
  | 'denied'
  | 'not_configured' // no EAS project id yet (see docs/API_INTEGRATIONS.md)
  | 'registered'
  | 'error';

// Show alerts while the app is open too; the in-app lists update over Realtime anyway.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

/**
 * Registers this device for push notifications for `app` once the user is signed in, and calls
 * `onOpen` with the notification's data when the user taps one (including a cold start).
 */
export function usePushNotifications({
  app,
  onOpen,
}: {
  app: 'customer' | 'rider' | 'merchant';
  onOpen?: (data: Record<string, unknown>) => void;
}): PushStatus {
  const { client, status: authStatus, session } = useAuth();
  const [status, setStatus] = useState<PushStatus>('idle');
  const openRef = useRef(onOpen);
  openRef.current = onOpen;
  const userId = session?.user.id;

  useEffect(() => {
    if (authStatus !== 'signedIn' || !userId) return;
    if (Platform.OS === 'web' || !Device.isDevice) {
      setStatus('unsupported');
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        if (Platform.OS === 'android') {
          await Notifications.setNotificationChannelAsync('default', {
            name: 'Orders and deliveries',
            importance: Notifications.AndroidImportance.MAX,
            vibrationPattern: [0, 400, 200, 400],
            lightColor: theme.colors.primary,
          });
        }
        let { status: permission } = await Notifications.getPermissionsAsync();
        if (permission !== 'granted') {
          permission = (await Notifications.requestPermissionsAsync()).status;
        }
        if (permission !== 'granted') {
          if (!cancelled) setStatus('denied');
          return;
        }
        const projectId =
          (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas
            ?.projectId ?? Constants.easConfig?.projectId;
        if (!projectId) {
          console.warn('Push notifications need an EAS project id (run `eas init`).');
          if (!cancelled) setStatus('not_configured');
          return;
        }
        const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
        const r = await registerPushToken(client, {
          token,
          platform: Platform.OS === 'ios' ? 'ios' : 'android',
          app,
        });
        if (cancelled) return;
        if (r.ok) setCurrentPushToken(token);
        setStatus(r.ok ? 'registered' : 'error');
      } catch (e) {
        console.warn('Push registration failed', e);
        if (!cancelled) setStatus('error');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [client, authStatus, userId, app]);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    const open = (r: Notifications.NotificationResponse | null) => {
      const data = r?.notification.request.content.data;
      if (data && openRef.current) openRef.current(data as Record<string, unknown>);
    };
    void Notifications.getLastNotificationResponseAsync().then(open);
    const sub = Notifications.addNotificationResponseReceivedListener(open);
    return () => sub.remove();
  }, []);

  return status;
}
