import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, AppState, Platform, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { isOnline, probeNetwork, reportNetwork, subscribeNetwork } from '@oyoo/api-client';
import { theme } from '@oyoo/theme';
import { AppText } from '../components/AppText';
import { Alert } from '../components/States';
import { useT } from '../i18n/I18nProvider';

/** Whether the last request reached the server. Starts as online. */
export function useOnline(): boolean {
  return useSyncExternalStore(subscribeNetwork, isOnline, isOnline);
}

/** Runs `callback` each time the connection comes back, e.g. to reload a screen. */
export function useOnReconnect(callback: () => void): void {
  const latest = useRef(callback);
  latest.current = callback;
  useEffect(
    () =>
      subscribeNetwork((online) => {
        if (online) latest.current();
      }),
    [],
  );
}

/** Tells the person that a screen shows a saved copy because the latest could not be loaded. */
export function SavedCopyNotice({ savedAt }: { savedAt: string }) {
  const t = useT();
  const at = new Date(savedAt);
  const sameDay = at.toDateString() === new Date().toDateString();
  const time = sameDay
    ? at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : at.toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  return <Alert tone="info" message={t('network.savedAt', { time })} />;
}

const PROBE_EVERY_MS = 6000;

/**
 * A small notice at the top of the screen while the server cannot be reached. It checks again every
 * few seconds, when the app returns to the foreground and when the browser reports a connection,
 * and disappears on its own once the connection is back. Render it once, after the navigator.
 */
export function OfflineBanner() {
  const t = useT();
  const online = useOnline();
  const insets = useSafeAreaInsets();
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    if (online) return;
    const timer = setInterval(() => void probeNetwork(), PROBE_EVERY_MS);
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void probeNetwork();
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [online]);

  // Browsers announce connection changes; phones are covered by failed requests and the checks above.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const goOnline = () => void probeNetwork();
    const goOffline = () => reportNetwork(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  if (online) return null;

  async function retry() {
    setChecking(true);
    await probeNetwork();
    setChecking(false);
  }

  return (
    <View pointerEvents="box-none" style={[styles.wrap, { top: insets.top + 6 }]}>
      <Pressable
        onPress={() => void retry()}
        accessibilityRole="button"
        accessibilityLabel={`${t('network.offline')} ${t('network.retry')}`}
        accessibilityLiveRegion="polite"
        testID="offline-banner"
        style={styles.pill}
      >
        <Ionicons name="cloud-offline-outline" size={16} color={theme.colors.onPrimary} />
        <AppText variant="small" color={theme.colors.onPrimary} style={styles.text}>
          {t('network.offline')}
        </AppText>
        {checking ? (
          <ActivityIndicator size="small" color={theme.colors.onPrimary} />
        ) : (
          <AppText variant="small" color={theme.colors.onPrimary} style={styles.retry}>
            {t('network.retry')}
          </AppText>
        )}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center', zIndex: 1000 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.xs,
    maxWidth: '92%',
    backgroundColor: 'rgba(17, 24, 39, 0.92)',
    borderRadius: theme.radii.pill,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.xs,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 6,
  },
  text: { flexShrink: 1 },
  retry: { fontWeight: '700', textDecorationLine: 'underline' },
});
