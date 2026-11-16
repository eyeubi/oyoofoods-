import { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { listNotifications, markNotificationsRead, type AppNotification } from '@oyoo/api-client';
import { theme } from '@oyoo/theme';
import { useAuth } from '../auth/AuthProvider';
import { AppText } from '../components/AppText';
import { EmptyState, ErrorState } from '../components/States';
import { useT } from '../i18n/I18nProvider';

export type NotificationApp = 'customer' | 'rider' | 'merchant';

// Mirrors private.notification_app in the database: which notification types belong to which app.
const MERCHANT_TYPES = ['order.new', 'order.review', 'store.%'];
const RIDER_TYPES = ['delivery.%', 'rider.%'];
const FILTERS: Record<NotificationApp, { include?: string[]; exclude?: string[] }> = {
  merchant: { include: MERCHANT_TYPES },
  rider: { include: RIDER_TYPES },
  customer: { exclude: [...MERCHANT_TYPES, ...RIDER_TYPES] },
};

const ICONS: Array<[prefix: string, icon: React.ComponentProps<typeof Ionicons>['name']]> = [
  ['announcement', 'megaphone-outline'],
  ['rider.announcement', 'megaphone-outline'],
  ['store.announcement', 'megaphone-outline'],
  ['order.refund', 'cash-outline'],
  ['order.review', 'star-outline'],
  ['order.', 'receipt-outline'],
  ['delivery.', 'bicycle-outline'],
  ['support.', 'chatbubbles-outline'],
  ['store.', 'people-outline'],
];

function timeAgo(iso: string, t: ReturnType<typeof useT>): string {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return t('time.justNow');
  if (s < 3600) return t('time.minutesAgo', { n: Math.round(s / 60) });
  if (s < 86400) return t('time.hoursAgo', { n: Math.round(s / 3600) });
  return new Date(iso).toLocaleDateString();
}

/** Unread count for the app's notifications, kept live over Realtime. */
export function useUnreadNotifications(app: NotificationApp): number {
  const { client, session } = useAuth();
  const userId = session?.user.id;
  const [count, setCount] = useState(0);

  const load = useCallback(async () => {
    if (!userId) {
      setCount(0);
      return;
    }
    const r = await listNotifications(client, FILTERS[app], 50);
    if (r.ok) setCount(r.data.filter((n) => !n.read_at).length);
  }, [client, userId, app]);

  useEffect(() => {
    void load();
    if (!userId) return;
    // The name is unique per bell: several bells can be mounted at once (one per tab header), and
    // supabase-js hands back the already-subscribed channel for a repeated name, which then throws.
    const channel = client
      .channel(`notifications-badge-${app}-${userId}-${Math.random().toString(36).slice(2)}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` },
        () => void load(),
      )
      .subscribe();
    return () => {
      void client.removeChannel(channel);
    };
  }, [client, userId, app, load]);

  return count;
}

/** Header button with an unread badge. */
export function NotificationBell({
  app,
  onPress,
  color = theme.colors.text,
}: {
  app: NotificationApp;
  onPress: () => void;
  /** Icon colour, e.g. white on a coloured header. */
  color?: string;
}) {
  const unread = useUnreadNotifications(app);
  const t = useT();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={unread ? t('notif.unread', { count: unread }) : t('notif.title')}
      hitSlop={12}
      style={styles.bell}
    >
      <Ionicons name="notifications-outline" size={24} color={color} />
      {unread ? (
        <View style={styles.badge}>
          <AppText variant="small" color={theme.colors.onPrimary}>
            {unread > 9 ? '9+' : unread}
          </AppText>
        </View>
      ) : null}
    </Pressable>
  );
}

/**
 * Inbox of the app's notifications. Everything shown is marked read; tapping an item calls
 * `onOpen` with its data (the same handler push notifications use).
 */
export function NotificationsScreen({
  app,
  onOpen,
}: {
  app: NotificationApp;
  onOpen: (data: Record<string, unknown>, type: string) => void;
}) {
  const { client } = useAuth();
  const t = useT();
  const [items, setItems] = useState<AppNotification[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const r = await listNotifications(client, FILTERS[app], 50);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    setError(null);
    setItems(r.data);
    void markNotificationsRead(
      client,
      r.data.filter((n) => !n.read_at).map((n) => n.id),
    );
  }, [client, app]);

  useEffect(() => {
    void load();
  }, [load]);

  if (error && !items) return <ErrorState message={error} onRetry={load} />;

  return (
    <FlatList
      style={{ backgroundColor: theme.colors.background }}
      contentContainerStyle={styles.list}
      data={items ?? []}
      keyExtractor={(n) => n.id}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          tintColor={theme.colors.primary}
          onRefresh={async () => {
            setRefreshing(true);
            await load();
            setRefreshing(false);
          }}
        />
      }
      ListEmptyComponent={
        items ? <EmptyState title={t('notif.empty')} message={t('notif.emptyBody')} /> : undefined
      }
      renderItem={({ item }) => {
        const icon = ICONS.find(([p]) => item.type.startsWith(p))?.[1] ?? 'notifications-outline';
        return (
          <Pressable
            onPress={() => onOpen(item.data ?? {}, item.type)}
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.row,
              !item.read_at && styles.unread,
              pressed && { opacity: 0.7 },
            ]}
          >
            <Ionicons name={icon} size={22} color={theme.colors.primary} />
            <View style={{ flex: 1, gap: 2 }}>
              <AppText variant="bodyStrong">{item.title}</AppText>
              <AppText variant="caption" muted>
                {item.body}
              </AppText>
              <AppText variant="small" muted>
                {timeAgo(item.created_at, t)}
              </AppText>
            </View>
          </Pressable>
        );
      }}
    />
  );
}

const styles = StyleSheet.create({
  list: { padding: theme.spacing.lg, gap: theme.spacing.sm },
  row: {
    flexDirection: 'row',
    gap: theme.spacing.md,
    padding: theme.spacing.md,
    borderRadius: theme.radii.md,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  unread: { borderColor: theme.colors.primary, backgroundColor: theme.colors.primarySoft },
  bell: {
    paddingHorizontal: theme.spacing.md,
    minWidth: 44,
    minHeight: 44,
    justifyContent: 'center',
  },
  badge: {
    position: 'absolute',
    top: 4,
    right: 4,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.colors.primary,
  },
});
