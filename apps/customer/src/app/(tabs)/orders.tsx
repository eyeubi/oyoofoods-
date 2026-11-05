import { useCallback, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { listMyOrders, type OrderSummary } from '@oyoo/api-client';
import { formatMoney } from '@oyoo/domain';
import { theme } from '@oyoo/theme';
import {
  AppText,
  Button,
  EmptyState,
  ErrorState,
  LoadingState,
  OrderStatusBadge,
  useAuth,
  useT,
} from '@oyoo/ui';
import { SignInPrompt } from '@/components/SignInPrompt';

const PAGE = 20;

export default function Orders() {
  const { client, status } = useAuth();
  const t = useT();
  const [orders, setOrders] = useState<OrderSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  const load = useCallback(async () => {
    if (status !== 'signedIn') return;
    setError(null);
    const r = await listMyOrders(client, { limit: PAGE });
    if (r.ok) {
      setOrders(r.data);
      setHasMore(r.data.length === PAGE);
    } else setError(r.error);
  }, [client, status]);

  // Refresh whenever the tab gains focus so new orders and status changes appear.
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  async function loadMore() {
    if (!orders?.length || !hasMore || loadingMore) return;
    setLoadingMore(true);
    const r = await listMyOrders(client, {
      limit: PAGE,
      before: orders[orders.length - 1]!.created_at,
    });
    setLoadingMore(false);
    if (r.ok) {
      setOrders([...orders, ...r.data]);
      setHasMore(r.data.length === PAGE);
    }
  }

  if (status !== 'signedIn') {
    return <SignInPrompt title={t('orders.title')} message={t('orders.signInMessage')} />;
  }
  if (error && !orders) return <ErrorState message={error} onRetry={load} />;
  if (!orders) return <LoadingState />;

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <FlatList
        data={orders}
        keyExtractor={(o) => o.id}
        contentContainerStyle={styles.list}
        onEndReached={loadMore}
        onEndReachedThreshold={0.4}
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
        ListHeaderComponent={<AppText variant="h1">{t('orders.heading')}</AppText>}
        ListEmptyComponent={
          <View style={{ gap: theme.spacing.md }}>
            <EmptyState title={t('orders.empty')} message={t('orders.emptyBody')} />
            <Button title={t('orders.findFood')} onPress={() => router.navigate('/(tabs)')} />
          </View>
        }
        ListFooterComponent={
          loadingMore ? <LoadingState label={t('orders.loadingMore')} /> : undefined
        }
        renderItem={({ item }) => (
          <Pressable
            onPress={() => router.push({ pathname: '/orders/[id]', params: { id: item.id } })}
            accessibilityRole="button"
            accessibilityLabel={t('orders.rowLabel', {
              number: item.order_number,
              store: item.store?.name ?? t('orders.restaurant'),
            })}
            style={({ pressed }) => [styles.row, pressed && { opacity: 0.8 }]}
          >
            <View style={{ flex: 1, gap: theme.spacing.xxs }}>
              <AppText variant="bodyStrong">{item.store?.name ?? t('orders.restaurant')}</AppText>
              <AppText variant="small" muted>
                {item.order_number} · {new Date(item.created_at).toLocaleString()} ·{' '}
                {t('orders.items', { count: item.item_count })}
              </AppText>
              <OrderStatusBadge status={item.status} />
            </View>
            <AppText variant="bodyStrong">{formatMoney(item.total, item.currency)}</AppText>
          </Pressable>
        )}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.colors.background },
  list: { padding: theme.spacing.lg, gap: theme.spacing.md, flexGrow: 1 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
    padding: theme.spacing.lg,
    borderRadius: theme.radii.lg,
    backgroundColor: theme.colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.colors.border,
  },
});
