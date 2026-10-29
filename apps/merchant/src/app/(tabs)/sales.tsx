import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import {
  getSalesSummary,
  listMerchantPayouts,
  type MerchantPayout,
  type SalesSummary,
} from '@oyoo/api-client';
import { formatMoney } from '@oyoo/domain';
import { theme } from '@oyoo/theme';
import {
  Alert,
  AppText,
  Badge,
  Card,
  Chip,
  Divider,
  ErrorState,
  LoadingState,
  Row,
  Screen,
  useAuth,
} from '@oyoo/ui';
import { useCurrentStore } from '@/state/merchant';

const PERIODS = [
  { key: 'today', label: 'Today' },
  { key: '7d', label: '7 days' },
  { key: '30d', label: '30 days' },
] as const;

function range(key: (typeof PERIODS)[number]['key']): [Date, Date] {
  const end = new Date(Date.now() + 60_000);
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  if (key === '7d') start.setDate(start.getDate() - 6);
  if (key === '30d') start.setDate(start.getDate() - 29);
  return [start, end];
}

export default function Sales() {
  const { client } = useAuth();
  const { store, canEditMenu } = useCurrentStore();
  const [period, setPeriod] = useState<(typeof PERIODS)[number]['key']>('today');
  const [summary, setSummary] = useState<SalesSummary | null>(null);
  const [payouts, setPayouts] = useState<MerchantPayout[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!canEditMenu) return;
    const [from, to] = range(period);
    const [s, p] = await Promise.all([
      getSalesSummary(client, store.id, from, to),
      listMerchantPayouts(client, store.id),
    ]);
    if (s.ok) {
      setSummary(s.data);
      setError(null);
    } else setError(s.error);
    if (p.ok) setPayouts(p.data);
  }, [client, store.id, period, canEditMenu]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  if (!canEditMenu)
    return (
      <Screen>
        <Alert
          tone="info"
          message="Sales and settlements are visible to store owners and managers."
        />
      </Screen>
    );
  if (error && !summary) return <ErrorState message={error} onRetry={load} />;
  if (!summary) return <LoadingState />;
  const m = (v: number) => formatMoney(v, summary.currency);

  return (
    <Screen scroll>
      <Row>
        {PERIODS.map((p) => (
          <Chip
            key={p.key}
            label={p.label}
            selected={period === p.key}
            onPress={() => setPeriod(p.key)}
          />
        ))}
      </Row>
      <View style={styles.grid}>
        <Stat label="Orders" value={String(summary.orders_total)} />
        <Stat label="Delivered" value={String(summary.orders_delivered)} />
        <Stat label="In progress" value={String(summary.orders_in_progress)} />
        <Stat label="Cancelled / rejected" value={String(summary.orders_cancelled)} />
      </View>
      <Card>
        <AppText variant="h3">Earnings from delivered orders</AppText>
        <Line label="Sales (items after discounts)" value={m(summary.gross_sales)} />
        <Line label="Oyoo Foods commission" value={`−${m(summary.commission)}`} />
        {summary.refunds ? <Line label="Refunds" value={`−${m(summary.refunds)}`} /> : null}
        <Divider />
        <Line label="Your net earnings" value={m(summary.net_earnings)} strong />
        <AppText variant="small" muted>
          Delivery and service fees are collected by Oyoo Foods and are not part of your sales.
        </AppText>
      </Card>
      <Card>
        <AppText variant="h3">Settlement</AppText>
        <Line label="Awaiting payout (all time)" value={m(summary.pending_settlement)} strong />
        <AppText variant="small" muted>
          Earnings are credited when an order is delivered and paid out on the settlement schedule.
        </AppText>
      </Card>
      <Card>
        <AppText variant="h3">Payout history</AppText>
        {payouts.length === 0 ? <AppText muted>No payouts yet.</AppText> : null}
        {payouts.map((p) => (
          <View key={p.id} style={styles.payout}>
            <View style={{ flex: 1 }}>
              <AppText>
                {p.period_start} → {p.period_end}
              </AppText>
              <Badge
                label={p.status}
                tone={p.status === 'paid' ? 'success' : p.status === 'failed' ? 'error' : 'warning'}
              />
            </View>
            <AppText variant="bodyStrong">{formatMoney(p.net_amount, p.currency)}</AppText>
          </View>
        ))}
      </Card>
    </Screen>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.stat}>
      <AppText variant="h2">{value}</AppText>
      <AppText variant="small" muted>
        {label}
      </AppText>
    </View>
  );
}

function Line({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <View style={styles.line}>
      <AppText variant={strong ? 'bodyStrong' : 'body'} muted={!strong}>
        {label}
      </AppText>
      <AppText variant={strong ? 'bodyStrong' : 'body'}>{value}</AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.md },
  stat: {
    flexBasis: '46%',
    flexGrow: 1,
    padding: theme.spacing.lg,
    borderRadius: theme.radii.lg,
    backgroundColor: theme.colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.colors.border,
  },
  line: { flexDirection: 'row', justifyContent: 'space-between', gap: theme.spacing.md },
  payout: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md },
});
