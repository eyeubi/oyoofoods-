import { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { getOrder, merchantUpdateOrderStatus, type OrderDetail } from '@oyoo/api-client';
import { formatMoney, nextStatusesFor } from '@oyoo/domain';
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
  useT,
} from '@oyoo/ui';

const PREP_OPTIONS = [10, 15, 20, 30, 45, 60];
const ACTION_LABELS: Partial<Record<OrderStatus, string>> = {
  accepted: 'order.action.accepted',
  preparing: 'order.action.preparing',
  ready_for_pickup: 'order.action.ready_for_pickup',
};

export default function MerchantOrder() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { client } = useAuth();
  const t = useT();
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
      .channel(`merchant-order-${id}-${Math.random().toString(36).slice(2)}`)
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
            {t('order.placedAt', {
              time: new Date(order.placed_at ?? order.created_at).toLocaleString(),
            })}{' '}
            · {order.payment_method === 'cash' ? t('order.cash') : t('order.online')}
          </AppText>
          {order.scheduled_for ? (
            <Alert
              tone="info"
              message={t('order.scheduled', {
                time: new Date(order.scheduled_for).toLocaleString([], {
                  weekday: 'short',
                  hour: '2-digit',
                  minute: '2-digit',
                }),
              })}
            />
          ) : null}
          {order.estimated_ready_at ? (
            <AppText muted>
              {t('order.readyBy', {
                time: new Date(order.estimated_ready_at).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                }),
              })}
            </AppText>
          ) : null}
          {order.cancellation_reason ? (
            <AppText muted>{t('order.reason', { reason: order.cancellation_reason })}</AppText>
          ) : null}
        </Card>

        <Card>
          <AppText variant="h3">{t('order.items')}</AppText>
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
                    {t('order.note', { note: item.notes })}
                  </AppText>
                ) : null}
              </View>
              <AppText>{formatMoney(item.line_total, order.currency)}</AppText>
            </View>
          ))}
          <Divider />
          <View style={styles.row}>
            <AppText muted>{t('order.subtotal')}</AppText>
            <AppText>{formatMoney(order.subtotal, order.currency)}</AppText>
          </View>
          {order.discount_total ? (
            <View style={styles.row}>
              <AppText muted>{t('order.discount')}</AppText>
              <AppText>−{formatMoney(order.discount_total, order.currency)}</AppText>
            </View>
          ) : null}
          <View style={styles.row}>
            <AppText variant="bodyStrong">{t('order.customerPays')}</AppText>
            <AppText variant="bodyStrong">{formatMoney(order.total, order.currency)}</AppText>
          </View>
        </Card>

        {order.delivery_instructions ? (
          <Card>
            <AppText variant="h3">{t('order.deliveryNotes')}</AppText>
            <AppText>{order.delivery_instructions}</AppText>
          </Card>
        ) : null}

        {actionError ? <Alert message={actionError} /> : null}

        {order.status === 'placed' ? (
          <Card>
            <AppText variant="h3">{t('order.prepTime')}</AppText>
            <Row>
              {PREP_OPTIONS.slice(0, 3).map((m) => (
                <Chip
                  key={m}
                  label={t('common.minutes', { n: m })}
                  selected={prep === m}
                  onPress={() => setPrep(m)}
                />
              ))}
            </Row>
            <Row>
              {PREP_OPTIONS.slice(3).map((m) => (
                <Chip
                  key={m}
                  label={t('common.minutes', { n: m })}
                  selected={prep === m}
                  onPress={() => setPrep(m)}
                />
              ))}
            </Row>
          </Card>
        ) : null}

        {forward.map((to) => (
          <Button
            key={to}
            title={t(ACTION_LABELS[to] ?? `status.order.${to}`)}
            onPress={() => move(to)}
            loading={busy === to}
          />
        ))}

        {reasonFor ? (
          <Card>
            <TextField
              label={reasonFor === 'rejected' ? t('order.rejectWhy') : t('order.cancelWhy')}
              value={reason}
              onChangeText={setReason}
              placeholder={t('order.reasonPlaceholder')}
              maxLength={300}
            />
            <Button
              title={t('common.confirm')}
              variant="danger"
              onPress={() => move(reasonFor, reason)}
              loading={busy === reasonFor}
              disabled={!reason.trim()}
            />
            <Button title={t('common.back')} variant="ghost" onPress={() => setReasonFor(null)} />
          </Card>
        ) : (
          <>
            {next.includes('rejected') ? (
              <Button
                title={t('order.reject')}
                variant="secondary"
                onPress={() => setReasonFor('rejected')}
              />
            ) : null}
            {next.includes('cancelled') ? (
              <Button
                title={t('order.cancel')}
                variant="ghost"
                onPress={() => setReasonFor('cancelled')}
              />
            ) : null}
          </>
        )}
        {!next.length && order.status === 'ready_for_pickup' ? (
          <AppText muted center>
            {t('order.waitingRider')}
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
