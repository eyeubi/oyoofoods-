import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Vibration, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { listStoreOrders, type StoreOrderSummary } from '@oyoo/api-client';
import { formatMoney } from '@oyoo/domain';
import { theme } from '@oyoo/theme';
import type { OrderStatus } from '@oyoo/types';
import {
  Badge,
  Alert,
  AppText,
  Chip,
  EmptyState,
  ErrorState,
  LoadingState,
  OrderStatusBadge,
  Row,
  useAuth,
  useOnReconnect,
  useT,
} from '@oyoo/ui';
import { AnswerCountdown } from '@/components/AnswerCountdown';
import { BusyBar } from '@/components/BusyBar';
import { useCurrentStore } from '@/state/merchant';

const TABS: Array<{ key: string; label: string; statuses: OrderStatus[] }> = [
  { key: 'new', label: 'orders.tab.new', statuses: ['placed'] },
  {
    key: 'active',
    label: 'orders.tab.active',
    statuses: ['accepted', 'preparing', 'ready_for_pickup', 'picked_up', 'on_the_way'],
  },
  {
    key: 'past',
    label: 'orders.tab.past',
    statuses: ['delivered', 'cancelled', 'rejected', 'delivery_failed', 'payment_failed'],
  },
];

export default function OrdersTab() {
  const { client } = useAuth();
  const { store, acceptMinutes } = useCurrentStore();
  const t = useT();
  const [tab, setTab] = useState('new');
  const [orders, setOrders] = useState<StoreOrderSummary[] | null>(null);
  const [newCount, setNewCount] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const tabRef = useRef(tab);
  tabRef.current = tab;

  const load = useCallback(async () => {
    const statuses = TABS.find((t) => t.key === tabRef.current)!.statuses;
    const [list, incoming] = await Promise.all([
      listStoreOrders(client, store.id, statuses, { limit: 50 }),
      listStoreOrders(client, store.id, ['placed'], { limit: 50 }),
    ]);
    if (list.ok) {
      setOrders(list.data);
      setError(null);
    } else setError(list.error);
    if (incoming.ok) setNewCount(incoming.data.length);
  }, [client, store.id]);

  useEffect(() => {
    setOrders(null);
    void load();
  }, [tab, load]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );
  // Orders placed while the connection was down never arrived over Realtime: reload once it is back.
  useOnReconnect(() => void load());

  // New orders arrive via Realtime (RLS limits this to the merchant's own stores).
  useEffect(() => {
    const channel = client
      .channel(`store-orders-${store.id}-${Math.random().toString(36).slice(2)}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'orders', filter: `store_id=eq.${store.id}` },
        () => {
          Vibration.vibrate([0, 400, 200, 400]);
          void load();
        },
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'orders', filter: `store_id=eq.${store.id}` },
        () => void load(),
      )
      .subscribe();
    return () => {
      void client.removeChannel(channel);
    };
  }, [client, store.id, load]);

  return (
    <View style={styles.fill}>
      <View style={styles.header}>
        {store.status !== 'approved' ? (
          <Alert
            tone="warning"
            message={
              store.status === 'pending'
                ? t('orders.pendingApproval')
                : t('orders.blocked', {
                    status: t(`status.approval.${store.status}`),
                    note: store.approval_note ?? t('orders.contactSupport'),
                  })
            }
          />
        ) : !store.is_open ? (
          <Alert tone="info" message={t('orders.storeClosed')} />
        ) : (
          <BusyBar />
        )}
        <Row>
          {TABS.map((tab_) => (
            <Chip
              key={tab_.key}
              label={
                tab_.key === 'new' && newCount ? `${t(tab_.label)} (${newCount})` : t(tab_.label)
              }
              selected={tab === tab_.key}
              onPress={() => setTab(tab_.key)}
            />
          ))}
        </Row>
      </View>
      {error && !orders ? (
        <ErrorState message={error} onRetry={load} />
      ) : !orders ? (
        <LoadingState />
      ) : (
        <FlatList
          data={orders}
          keyExtractor={(o) => o.id}
          contentContainerStyle={styles.list}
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
            <EmptyState
              title={
                tab === 'new'
                  ? t('orders.empty.new')
                  : tab === 'active'
                    ? t('orders.empty.active')
                    : t('orders.empty.past')
              }
              message={tab === 'new' ? t('orders.empty.newBody') : undefined}
            />
          }
          renderItem={({ item }) => (
            <Pressable
              onPress={() => router.push({ pathname: '/orders/[id]', params: { id: item.id } })}
              accessibilityRole="button"
              accessibilityLabel={t('orders.a11y', {
                number: item.order_number,
                count: item.item_count,
              })}
              style={({ pressed }) => [
                styles.card,
                item.status === 'placed' && styles.newCard,
                pressed && { opacity: 0.8 },
              ]}
            >
              <View style={{ flex: 1, gap: theme.spacing.xxs }}>
                <AppText variant="bodyStrong">
                  {item.order_number} · {t('orders.items', { count: item.item_count })}
                </AppText>
                <AppText variant="small" muted>
                  {item.contact_name ?? t('orders.customer')} ·{' '}
                  {new Date(item.placed_at ?? item.created_at).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </AppText>
                {item.scheduled_for ? (
                  <AppText variant="small" color={theme.colors.info}>
                    {t('orders.scheduledDue', {
                      time: new Date(item.scheduled_for).toLocaleString([], {
                        weekday: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      }),
                    })}
                  </AppText>
                ) : null}
                <View style={{ flexDirection: 'row', gap: theme.spacing.xs, flexWrap: 'wrap' }}>
                  <OrderStatusBadge status={item.status} />
                  {item.status === 'placed' && item.placed_at ? (
                    <AnswerCountdown
                      placedAt={item.placed_at}
                      scheduledFor={item.scheduled_for}
                      prepMinutes={store.prep_time_minutes}
                      limitMinutes={acceptMinutes}
                    />
                  ) : null}
                  {item.kitchen_late_notified_at &&
                  (item.status === 'accepted' || item.status === 'preparing') ? (
                    <Badge label={t('orders.late')} tone="error" />
                  ) : null}
                </View>
              </View>
              <AppText variant="bodyStrong">{formatMoney(item.total, item.currency)}</AppText>
            </Pressable>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: theme.colors.background },
  header: { padding: theme.spacing.lg, paddingBottom: 0, gap: theme.spacing.md },
  list: { padding: theme.spacing.lg, gap: theme.spacing.md, flexGrow: 1 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
    padding: theme.spacing.lg,
    borderRadius: theme.radii.lg,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  newCard: { borderColor: theme.colors.primary, borderWidth: 2 },
});
