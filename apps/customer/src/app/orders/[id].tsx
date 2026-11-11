import { useCallback, useEffect, useState } from 'react';
import { Alert as NativeAlert, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { cancelMyOrder, getOrder, type OrderDetail } from '@oyoo/api-client';
import { estimateArrival, formatMoney, isTerminalStatus } from '@oyoo/domain';
import { theme } from '@oyoo/theme';
import type { OrderStatus } from '@oyoo/types';
import {
  Alert,
  AppText,
  Button,
  Card,
  ErrorState,
  LoadingState,
  OrderStatusBadge,
  SavedCopyNotice,
  localizeMessage,
  useI18n,
  useAuth,
  useOnReconnect,
  useT,
} from '@oyoo/ui';
import { PriceBreakdown } from '@/components/PriceBreakdown';
import { RateOrder } from '@/components/RateOrder';
import { RiderTracker } from '@/components/RiderTracker';
import { PAYMENT_MESSAGES, payOnline, type PaymentOutcome } from '@/lib/payments';
import { cacheKeys, dropCache, readCache, writeCache } from '@/state/cache';
import { useAppState } from '@/state/app';
import { useCart } from '@/state/cart';

/** Happy-path steps shown as a progress timeline. */
const STEPS: OrderStatus[] = [
  'placed',
  'accepted',
  'preparing',
  'ready_for_pickup',
  'picked_up',
  'on_the_way',
  'delivered',
];

export default function OrderScreen() {
  const { id, placed, payment } = useLocalSearchParams<{
    id: string;
    placed?: string;
    payment?: PaymentOutcome;
  }>();
  const { client, session } = useAuth();
  const userId = session?.user.id ?? null;
  const t = useT();
  const { language } = useI18n();
  const { settings } = useAppState();
  const cart = useCart();
  const [order, setOrder] = useState<OrderDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);
  const [outcome, setOutcome] = useState<PaymentOutcome | null>(payment ?? null);

  // Set while the screen shows the copy saved on this phone because the order could not be loaded.
  const [savedAt, setSavedAt] = useState<string | null>(null);

  const load = useCallback(async () => {
    const key = userId ? cacheKeys.order(userId, id) : null;
    const r = await getOrder(client, id);
    if (r.ok) {
      setOrder(r.data);
      setError(null);
      setSavedAt(null);
      // Only open orders are kept, so a rider's details stay at hand on a weak signal.
      if (key) void (isTerminalStatus(r.data.status) ? dropCache(key) : writeCache(key, r.data));
      return;
    }
    setError(r.error);
    const saved = key ? await readCache<OrderDetail>(key) : null;
    if (saved) {
      setOrder((now) => now ?? saved.data);
      setSavedAt(saved.savedAt);
    }
  }, [client, id, userId]);
  useOnReconnect(() => void load());

  useEffect(() => {
    void load();
    // Live updates: RLS limits this subscription to the customer's own order.
    const channel = client
      .channel(`order-${id}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'orders', filter: `id=eq.${id}` },
        () => void load(),
      )
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'order_status_history',
          filter: `order_id=eq.${id}`,
        },
        () => void load(),
      )
      .subscribe();
    return () => {
      void client.removeChannel(channel);
    };
  }, [client, id, load]);

  if (error && !order) return <ErrorState message={error} onRetry={load} />;
  if (!order) return <LoadingState />;

  const reachedAt = new Map(order.history.map((h) => [h.to_status, h.created_at]));
  const failed = isTerminalStatus(order.status) && order.status !== 'delivered';
  const currentStep = STEPS.indexOf(order.status);

  async function pay() {
    setPaying(true);
    setNotice(null);
    const r = await payOnline(client, order!.id);
    setPaying(false);
    if (r.ok) setOutcome(r.outcome);
    else setNotice(r.error);
    await load();
  }

  function confirmCancel() {
    NativeAlert.alert(
      t('order.cancelTitle'),
      order!.status === 'pending_payment' ? t('order.cancelUnpaid') : t('order.cancelNotAccepted'),
      [
        { text: t('order.keep'), style: 'cancel' },
        {
          text: t('order.cancel'),
          style: 'destructive',
          onPress: async () => {
            setCancelling(true);
            const r = await cancelMyOrder(client, order!.id, 'Cancelled by customer');
            setCancelling(false);
            if (r.ok) await load();
            else setNotice(r.error);
          },
        },
      ],
    );
  }

  function reorder() {
    const store = order!.store;
    if (!store) return;
    let blocked = false;
    for (const item of order!.items) {
      if (!item.product_id) continue;
      const result = cart.add(
        { id: store.id, name: store.name },
        {
          productId: item.product_id,
          productName: item.product_name,
          variantId: item.variant_id,
          variantName: item.variant_name,
          addonIds: item.addons.map((a) => a.addon_id).filter((x): x is string => Boolean(x)),
          addonNames: item.addons.map((a) => a.addon_name),
          unitPrice: item.unit_price + item.addons_unit_total,
          quantity: item.quantity,
          notes: item.notes,
        },
      );
      if (result === 'different_store') {
        blocked = true;
        break;
      }
    }
    if (blocked) {
      setNotice(t('order.reorderBlocked', { store: store.name }));
      return;
    }
    // Prices and availability are re-checked at checkout.
    router.push('/cart');
  }

  const arrival = estimateArrival({
    estimatedDeliveryAt: order.estimated_delivery_at,
    pickedUp: order.status === 'picked_up' || order.status === 'on_the_way',
  });

  return (
    <View style={styles.fill}>
      <Stack.Screen options={{ title: order.order_number }} />
      <ScrollView
        contentContainerStyle={styles.body}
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
      >
        {savedAt ? <SavedCopyNotice savedAt={savedAt} /> : null}
        {placed ? <Alert tone="success" message={t('order.placed')} /> : null}
        {notice ? <Alert message={notice} /> : null}
        {outcome && !(outcome === 'pending' && order.payment_status === 'succeeded') ? (
          <Alert
            tone={order.payment_status === 'succeeded' ? 'success' : PAYMENT_MESSAGES[outcome].tone}
            message={
              order.payment_status === 'succeeded'
                ? t(PAYMENT_MESSAGES.paid.key)
                : t(PAYMENT_MESSAGES[outcome].key)
            }
          />
        ) : null}

        {order.status === 'pending_payment' ? (
          <Card>
            <AppText variant="h3">{t('order.paymentNeeded')}</AppText>
            <AppText muted>{t('order.paymentNeededBody')}</AppText>
            <Button
              title={t('order.payAmount', { amount: formatMoney(order.total, order.currency) })}
              onPress={() => void pay()}
              loading={paying}
              testID="pay-now"
            />
          </Card>
        ) : null}

        {order.scheduled_for && !isTerminalStatus(order.status) ? (
          <Alert
            tone="info"
            message={t('order.scheduled', {
              time: new Date(order.scheduled_for).toLocaleString([], {
                weekday: 'long',
                hour: 'numeric',
                minute: '2-digit',
              }),
            })}
          />
        ) : null}
        <Card>
          <AppText variant="h2">{order.store?.name ?? t('orders.restaurant')}</AppText>
          <OrderStatusBadge status={order.status} />
          {order.cancellation_reason && failed ? (
            <AppText muted>
              {t('order.reason', { reason: localizeMessage(order.cancellation_reason, language) })}
            </AppText>
          ) : null}
          {arrival && !isTerminalStatus(order.status) && order.status !== 'pending_payment' ? (
            <AppText muted={!arrival.late} testID="order-arrival">
              {arrival.late
                ? t('order.late')
                : t('order.arrivingAt', {
                    time: arrival.at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
                  })}
            </AppText>
          ) : null}
          {order.status === 'placed' && !order.scheduled_for ? (
            <AppText variant="small" muted testID="order-answer-promise">
              {t('order.answerPromise', { minutes: settings?.merchant_accept_minutes ?? 10 })}
            </AppText>
          ) : null}
        </Card>

        {!failed ? (
          <Card>
            <AppText variant="h3">{t('order.progress')}</AppText>
            {STEPS.map((step, i) => {
              const done = i <= currentStep;
              const at = reachedAt.get(step);
              return (
                <View
                  key={step}
                  style={styles.step}
                  accessibilityLabel={
                    done
                      ? t('order.stepDone', { step: t(`status.order.${step}`) })
                      : t(`status.order.${step}`)
                  }
                >
                  <Ionicons
                    name={done ? 'checkmark-circle' : 'ellipse-outline'}
                    size={22}
                    color={done ? theme.colors.success : theme.colors.border}
                  />
                  <AppText
                    style={{ flex: 1 }}
                    color={done ? theme.colors.text : theme.colors.textMuted}
                  >
                    {t(`status.order.${step}`)}
                  </AppText>
                  {at ? (
                    <AppText variant="small" muted>
                      {new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </AppText>
                  ) : null}
                </View>
              );
            })}
            {['accepted', 'preparing', 'ready_for_pickup', 'picked_up', 'on_the_way'].includes(
              order.status,
            ) ? (
              <RiderTracker
                orderId={order.id}
                destination={{
                  latitude: order.delivery_latitude,
                  longitude: order.delivery_longitude,
                }}
              />
            ) : null}
          </Card>
        ) : null}

        {order.delivery_code && !isTerminalStatus(order.status) ? (
          <Card>
            <AppText variant="h3">{t('order.deliveryCode')}</AppText>
            <AppText
              variant="display"
              accessibilityLabel={t('order.deliveryCodeLabel', {
                code: order.delivery_code.split('').join(' '),
              })}
            >
              {order.delivery_code}
            </AppText>
            <AppText variant="caption" muted>
              {t('order.deliveryCodeNote')}
            </AppText>
          </Card>
        ) : null}

        <Card>
          <AppText variant="h3">{t('order.items')}</AppText>
          {order.items.map((item) => (
            <View key={item.id} style={styles.item}>
              <View style={{ flex: 1 }}>
                <AppText>
                  {item.quantity}× {item.product_name}
                  {item.variant_name ? ` (${item.variant_name})` : ''}
                </AppText>
                {item.addons.length ? (
                  <AppText variant="caption" muted>
                    {item.addons.map((a) => a.addon_name).join(', ')}
                  </AppText>
                ) : null}
                {item.notes ? (
                  <AppText variant="caption" muted>
                    “{item.notes}”
                  </AppText>
                ) : null}
              </View>
              <AppText>{formatMoney(item.line_total, order.currency)}</AppText>
            </View>
          ))}
          <PriceBreakdown
            currency={order.currency}
            discountLabel={order.deal_discount > 0 ? t('price.dealDiscount') : undefined}
            value={{
              subtotal: order.subtotal,
              discount: order.discount_total,
              deliveryFee: order.delivery_fee,
              serviceFee: order.service_fee,
              tax: order.tax_total,
              tip: order.tip_amount,
              total: order.total,
            }}
          />
          <AppText variant="small" muted>
            {t('order.placedAt', {
              payment: t(paymentLabel(order.payment_method, order.payment_status)),
              time: new Date(order.created_at).toLocaleString(),
            })}
          </AppText>
        </Card>

        <Card>
          <AppText variant="h3">{t('order.address')}</AppText>
          <AppText>
            {order.delivery_address_line}, {order.delivery_city}
          </AppText>
          {order.delivery_instructions ? (
            <AppText muted>{order.delivery_instructions}</AppText>
          ) : null}
        </Card>

        {order.status === 'placed' || order.status === 'pending_payment' ? (
          <Button
            title={t('order.cancel')}
            variant="danger"
            onPress={confirmCancel}
            loading={cancelling}
          />
        ) : null}
        {order.status === 'delivered' ? <RateOrder order={order} onDone={load} /> : null}
        {isTerminalStatus(order.status) ? (
          <Button title={t('order.again')} variant="secondary" onPress={reorder} />
        ) : null}
        <Button
          title={t('order.help')}
          variant="ghost"
          onPress={() =>
            router.push({
              pathname: '/support/new',
              params: { order: order.id, orderNumber: order.order_number },
            })
          }
        />
      </ScrollView>
    </View>
  );
}

/** Translation key for the payment line under the order total. */
function paymentLabel(method: 'cash' | 'online', status: string): string {
  if (status === 'refund_pending') return 'order.pay.refundPending';
  if (status === 'refunded') return 'order.pay.refunded';
  if (status === 'partially_refunded') return 'order.pay.partlyRefunded';
  if (method === 'cash') return status === 'succeeded' ? 'order.pay.paidCash' : 'checkout.cash';
  return status === 'succeeded'
    ? 'order.pay.paidOnline'
    : status === 'cancelled'
      ? 'order.pay.notCompleted'
      : 'order.pay.awaiting';
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: theme.colors.background },
  body: { padding: theme.spacing.lg, gap: theme.spacing.lg },
  step: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md, minHeight: 32 },
  item: { flexDirection: 'row', gap: theme.spacing.sm },
});
