import { useCallback, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import {
  getRiderEarnings,
  listDeliveryHistory,
  type DeliveryHistoryItem,
  type RiderEarnings,
} from '@oyoo/api-client';
import { formatMoney } from '@oyoo/domain';
import { theme } from '@oyoo/theme';
import { Alert, AppText, Badge, Card, Chip, Row, useAuth } from '@oyoo/ui';
import { useRider } from '@/state/rider';

type Period = 'today' | 'week' | 'month';

function periodStart(p: Period): Date {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  if (p === 'week') d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); // Monday
  if (p === 'month') d.setDate(1);
  return d;
}

export default function Earnings() {
  const { client } = useAuth();
  const { currency } = useRider();
  const [period, setPeriod] = useState<Period>('today');
  const [summary, setSummary] = useState<RiderEarnings | null>(null);
  const [history, setHistory] = useState<DeliveryHistoryItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const [s, h] = await Promise.all([
      getRiderEarnings(client, periodStart(period), tomorrow),
      listDeliveryHistory(client),
    ]);
    if (s.ok) setSummary(s.data);
    if (h.ok) setHistory(h.data);
    setError(!s.ok ? s.error : !h.ok ? h.error : null);
  }, [client, period]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const cur = summary?.currency ?? currency;

  return (
    <FlatList
      style={{ backgroundColor: theme.colors.background }}
      contentContainerStyle={styles.content}
      data={history}
      keyExtractor={(d) => d.id}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={async () => {
            setRefreshing(true);
            await load();
            setRefreshing(false);
          }}
        />
      }
      ListHeaderComponent={
        <View style={{ gap: theme.spacing.lg }}>
          {error ? <Alert tone="error" message={error} /> : null}
          <Row>
            <Chip label="Today" selected={period === 'today'} onPress={() => setPeriod('today')} />
            <Chip
              label="This week"
              selected={period === 'week'}
              onPress={() => setPeriod('week')}
            />
            <Chip
              label="This month"
              selected={period === 'month'}
              onPress={() => setPeriod('month')}
            />
          </Row>
          <Card>
            <AppText variant="small" muted>
              EARNINGS
            </AppText>
            <AppText variant="display" color={theme.colors.primaryPressed}>
              {formatMoney(summary?.earnings ?? 0, cur)}
            </AppText>
            <AppText muted>
              {summary?.deliveries ?? 0} deliver{summary?.deliveries === 1 ? 'y' : 'ies'} · cash
              collected {formatMoney(summary?.cash_collected ?? 0, cur)}
            </AppText>
          </Card>
          <View style={styles.pair}>
            <Card style={styles.half}>
              <AppText variant="small" muted>
                CASH IN HAND
              </AppText>
              <AppText variant="h3">{formatMoney(summary?.cash_in_hand ?? 0, cur)}</AppText>
              <AppText variant="caption" muted>
                Cash from customers to hand over to Oyoo Foods
              </AppText>
            </Card>
            <Card style={styles.half}>
              <AppText variant="small" muted>
                UNPAID EARNINGS
              </AppText>
              <AppText variant="h3">{formatMoney(summary?.unpaid_earnings ?? 0, cur)}</AppText>
              <AppText variant="caption" muted>
                Paid out in your next settlement
              </AppText>
            </Card>
          </View>
          <AppText variant="h3">Recent deliveries</AppText>
          {history.length === 0 ? <AppText muted>Completed deliveries appear here.</AppText> : null}
        </View>
      }
      renderItem={({ item }) => (
        <Card>
          <Row>
            <View style={{ flex: 1 }}>
              <AppText variant="bodyStrong">
                {item.order?.order_number ?? 'Order'} · {item.order?.delivery_city ?? ''}
              </AppText>
              <AppText variant="caption" muted>
                {new Date(item.delivered_at ?? item.created_at).toLocaleString()}
                {item.order?.payment_method === 'cash'
                  ? ` · cash ${formatMoney(item.order.total, item.order.currency)}`
                  : ''}
              </AppText>
            </View>
            {item.status === 'delivered' ? (
              <AppText variant="bodyStrong">{formatMoney(item.rider_fee, cur)}</AppText>
            ) : (
              <Badge label="Failed" tone="error" />
            )}
          </Row>
          {item.failure_reason && item.status === 'failed' ? (
            <AppText variant="caption" muted>
              {item.failure_reason}
            </AppText>
          ) : null}
        </Card>
      )}
    />
  );
}

const styles = StyleSheet.create({
  content: { padding: theme.spacing.lg, gap: theme.spacing.md },
  pair: { flexDirection: 'row', gap: theme.spacing.md, alignItems: 'stretch' },
  half: { flex: 1 },
});
