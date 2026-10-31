import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Vibration, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { listStoreOrders, type StoreOrderSummary } from '@oyoo/api-client';
import { formatMoney } from '@oyoo/domain';
import { theme } from '@oyoo/theme';
import type { OrderStatus } from '@oyoo/types';
import {
  Alert,
  AppText,
  Chip,
  EmptyState,
  ErrorState,
  LoadingState,
  OrderStatusBadge,
  Row,
  useAuth,
} from '@oyoo/ui';
import { useCurrentStore } from '@/state/merchant';

const TABS: Array<{ key: string; label: string; statuses: OrderStatus[] }> = [
  { key: 'new', label: 'New', statuses: ['placed'] },
  {
    key: 'active',
    label: 'In progress',
    statuses: ['accepted', 'preparing', 'ready_for_pickup', 'picked_up', 'on_the_way'],
  },
  {
    key: 'past',
    label: 'Past',
    statuses: ['delivered', 'cancelled', 'rejected', 'delivery_failed', 'payment_failed'],
  },
];

export default function OrdersTab() {
  const { client } = useAuth();
  const { store } = useCurrentStore();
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

  // New orders arrive via Realtime (RLS limits this to the merchant's own stores).
  useEffect(() => {
    const channel = client
      .channel(`store-orders-${store.id}`)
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
                ? 'Your store is awaiting approval. Customers cannot see it yet — finish your menu and upload documents in the Store tab.'
                : `Your store is ${store.status}. ${store.approval_note ?? 'Contact Oyoo Foods support.'}`
            }
          />
        ) : !store.is_open ? (
          <Alert
            tone="info"
            message="Your store is closed. Open it from the Store tab to receive orders."
          />
        ) : null}
        <Row>
          {TABS.map((t) => (
            <Chip
              key={t.key}
              label={t.key === 'new' && newCount ? `${t.label} (${newCount})` : t.label}
              selected={tab === t.key}
              onPress={() => setTab(t.key)}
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
                  ? 'No new orders'
                  : tab === 'active'
                    ? 'Nothing in progress'
                    : 'No past orders'
              }
              message={
                tab === 'new'
                  ? 'New orders appear here instantly, with a vibration alert.'
                  : undefined
              }
            />
          }
          renderItem={({ item }) => (
            <Pressable
              onPress={() => router.push({ pathname: '/orders/[id]', params: { id: item.id } })}
              accessibilityRole="button"
              accessibilityLabel={`Order ${item.order_number}, ${item.item_count} items`}
              style={({ pressed }) => [
                styles.card,
                item.status === 'placed' && styles.newCard,
                pressed && { opacity: 0.8 },
              ]}
            >
              <View style={{ flex: 1, gap: theme.spacing.xxs }}>
                <AppText variant="bodyStrong">
                  {item.order_number} · {item.item_count} {item.item_count === 1 ? 'item' : 'items'}
                </AppText>
                <AppText variant="small" muted>
                  {item.contact_name ?? 'Customer'} ·{' '}
                  {new Date(item.placed_at ?? item.created_at).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </AppText>
                {item.scheduled_for ? (
                  <AppText variant="small" color={theme.colors.info}>
                    Scheduled · due{' '}
                    {new Date(item.scheduled_for).toLocaleString([], {
                      weekday: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </AppText>
                ) : null}
                <OrderStatusBadge status={item.status} />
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
