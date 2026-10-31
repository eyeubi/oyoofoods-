import { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { getOrder, merchantUpdateOrderStatus, type OrderDetail } from '@oyoo/api-client';
import { formatMoney, nextStatusesFor, ORDER_STATUS_LABELS } from '@oyoo/domain';
import { theme } from '@oyoo/theme';
import type { OrderStatus } from '@oyoo/types';
import {
  Alert,
  AppText,
  Button,
  Card,
  Chip,
  Divider,
  ErrorState,
  LoadingState,
  OrderStatusBadge,
  Row,
  TextField,
  useAuth,
} from '@oyoo/ui';

const PREP_OPTIONS = [10, 15, 20, 30, 45, 60];
const ACTION_LABELS: Partial<Record<OrderStatus, string>> = {
  accepted: 'Accept order',
  preparing: 'Start preparing',
  ready_for_pickup: 'Mark ready for pickup',
};

export default function MerchantOrder() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { client } = useAuth();
  const [order, setOrder] = useState<OrderDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState<OrderStatus | null>(null);
  const [prep, setPrep] = useState(20);
  const [reasonFor, setReasonFor] = useState<'rejected' | 'cancelled' | null>(null);
  const [reason, setReason] = useState('');

  const load = useCallback(async () => {
    const r = await getOrder(client, id);
    if (r.ok) setOrder(r.data);
    else setError(r.error);
  }, [client, id]);

  useEffect(() => {
    void load();
    const channel = client
      .channel(`merchant-order-${id}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'orders', filter: `id=eq.${id}` },
        () => void load(),
      )
      .subscribe();
    return () => {
      void client.removeChannel(channel);
    };
  }, [client, id, load]);

  if (error && !order) return <ErrorState message={error} onRetry={load} />;
  if (!order) return <LoadingState />;

  const next = nextStatusesFor(order.status, 'merchant');
  const forward = next.filter((s) => s !== 'rejected' && s !== 'cancelled');

  async function move(to: OrderStatus, why?: string) {
    setBusy(to);
    setActionError(null);
    const r = await merchantUpdateOrderStatus(client, {
      orderId: order!.id,
      to,
      reason: why ?? null,
      prepMinutes: to === 'accepted' ? prep : null,
    });
    setBusy(null);
    if (!r.ok) {
      setActionError(r.error);
      return;
    }
    setReasonFor(null);
    setReason('');
    await load();
  }

  return (
    <View style={styles.fill}>
      <Stack.Screen options={{ title: order.order_number }} />
      <ScrollView contentContainerStyle={styles.body}>
        <Card>
          <OrderStatusBadge status={order.status} />
          <AppText muted>
            Placed {new Date(order.placed_at ?? order.created_at).toLocaleString()} ·{' '}
            {order.payment_method === 'cash' ? 'Cash on delivery' : 'Paid online'}
          </AppText>
          {order.scheduled_for ? (
            <Alert
              tone="info"
              message={`Scheduled order: deliver at ${new Date(order.scheduled_for).toLocaleString(
                [],
                {
                  weekday: 'short',
                  hour: '2-digit',
                  minute: '2-digit',
                },
              )}. A rider is assigned shortly before; you get a reminder when it is time to start cooking.`}
            />
          ) : null}
          {order.estimated_ready_at ? (
            <AppText muted>
              Ready by{' '}
              {new Date(order.estimated_ready_at).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              })}
            </AppText>
          ) : null}
          {order.cancellation_reason ? (
            <AppText muted>Reason: {order.cancellation_reason}</AppText>
          ) : null}
        </Card>

        <Card>
          <AppText variant="h3">Items</AppText>
          {order.items.map((item) => (
            <View key={item.id} style={styles.item}>
              <AppText variant="h3" style={styles.qty}>
                {item.quantity}×
              </AppText>
              <View style={{ flex: 1 }}>
                <AppText variant="bodyStrong">
                  {item.product_name}
                  {item.variant_name ? ` · ${item.variant_name}` : ''}
                </AppText>
                {item.addons.length ? (
                  <AppText variant="caption" muted>
                    + {item.addons.map((a) => a.addon_name).join(', ')}
                  </AppText>
                ) : null}
                {item.notes ? (
                  <AppText variant="caption" color={theme.colors.warning}>
                    Note: {item.notes}
                  </AppText>
                ) : null}
              </View>
              <AppText>{formatMoney(item.line_total, order.currency)}</AppText>
            </View>
          ))}
          <Divider />
          <View style={styles.row}>
            <AppText muted>Items subtotal</AppText>
            <AppText>{formatMoney(order.subtotal, order.currency)}</AppText>
          </View>
          {order.discount_total ? (
            <View style={styles.row}>
              <AppText muted>Discount</AppText>
              <AppText>−{formatMoney(order.discount_total, order.currency)}</AppText>
            </View>
          ) : null}
          <View style={styles.row}>
            <AppText variant="bodyStrong">Customer pays</AppText>
            <AppText variant="bodyStrong">{formatMoney(order.total, order.currency)}</AppText>
          </View>
        </Card>

        {order.delivery_instructions ? (
          <Card>
            <AppText variant="h3">Delivery notes</AppText>
            <AppText>{order.delivery_instructions}</AppText>
          </Card>
        ) : null}

        {actionError ? <Alert message={actionError} /> : null}

        {order.status === 'placed' ? (
          <Card>
            <AppText variant="h3">Preparation time</AppText>
            <Row>
              {PREP_OPTIONS.slice(0, 3).map((m) => (
                <Chip key={m} label={`${m} min`} selected={prep === m} onPress={() => setPrep(m)} />
              ))}
            </Row>
            <Row>
              {PREP_OPTIONS.slice(3).map((m) => (
                <Chip key={m} label={`${m} min`} selected={prep === m} onPress={() => setPrep(m)} />
              ))}
            </Row>
          </Card>
        ) : null}

        {forward.map((to) => (
          <Button
            key={to}
            title={ACTION_LABELS[to] ?? ORDER_STATUS_LABELS[to]}
            onPress={() => move(to)}
            loading={busy === to}
          />
        ))}

        {reasonFor ? (
          <Card>
            <TextField
              label={
                reasonFor === 'rejected'
                  ? 'Why are you rejecting this order?'
                  : 'Why are you cancelling this order?'
              }
              value={reason}
              onChangeText={setReason}
              placeholder="e.g. Item out of stock"
              maxLength={300}
            />
            <Button
              title="Confirm"
              variant="danger"
              onPress={() => move(reasonFor, reason)}
              loading={busy === reasonFor}
              disabled={!reason.trim()}
            />
            <Button title="Back" variant="ghost" onPress={() => setReasonFor(null)} />
          </Card>
        ) : (
          <>
            {next.includes('rejected') ? (
              <Button
                title="Reject order"
                variant="secondary"
                onPress={() => setReasonFor('rejected')}
              />
            ) : null}
            {next.includes('cancelled') ? (
              <Button
                title="Cancel order"
                variant="ghost"
                onPress={() => setReasonFor('cancelled')}
              />
            ) : null}
          </>
        )}
        {!next.length && order.status === 'ready_for_pickup' ? (
          <AppText muted center>
            Waiting for a rider to collect this order.
          </AppText>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: theme.colors.background },
  body: { padding: theme.spacing.lg, gap: theme.spacing.md },
  item: { flexDirection: 'row', gap: theme.spacing.sm, alignItems: 'flex-start' },
  qty: { minWidth: 36, color: theme.colors.primaryPressed },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
});
