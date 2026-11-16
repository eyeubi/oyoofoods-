import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import {
  getOrder,
  ITEM_ISSUE_KINDS,
  ORDER_ISSUE_KINDS,
  reportOrderIssue,
  type OrderDetail,
  type OrderIssueKind,
} from '@oyoo/api-client';
import { theme } from '@oyoo/theme';
import {
  Alert,
  AppText,
  Button,
  Card,
  Chip,
  ErrorState,
  LoadingState,
  QuantityStepper,
  TextField,
  useAuth,
  useT,
} from '@oyoo/ui';

/** "Report a problem" for a delivered order: what went wrong, which items, and a note. */
export default function ReportProblem() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { client } = useAuth();
  const t = useT();
  const [order, setOrder] = useState<OrderDetail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [kind, setKind] = useState<OrderIssueKind | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    void getOrder(client, id).then((r) => (r.ok ? setOrder(r.data) : setLoadError(r.error)));
  }, [client, id]);

  if (loadError) return <ErrorState message={loadError} />;
  if (!order) return <LoadingState />;

  const items = Object.entries(counts)
    .filter(([, q]) => q > 0)
    .map(([orderItemId, quantity]) => ({ orderItemId, quantity }));
  const needsItems = kind !== null && ITEM_ISSUE_KINDS.includes(kind);
  const showItems = kind !== null && !['late', 'rider', 'other'].includes(kind);

  async function send() {
    if (!kind) return setError(t('issue.chooseKind'));
    if (needsItems && !items.length) return setError(t('issue.chooseItems'));
    setSending(true);
    setError(null);
    const r = await reportOrderIssue(client, {
      orderId: order!.id,
      kind,
      items: showItems ? items : [],
      note,
    });
    setSending(false);
    if (!r.ok) return setError(r.error);
    router.back();
  }

  return (
    <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
      <AppText muted>{t('issue.intro', { number: order.order_number })}</AppText>
      <Card>
        <AppText variant="h3">{t('issue.whatWrong')}</AppText>
        <View style={styles.chips}>
          {ORDER_ISSUE_KINDS.map((k) => (
            <Chip
              key={k}
              label={t(`issue.kind.${k}`)}
              selected={kind === k}
              onPress={() => setKind(k)}
            />
          ))}
        </View>
      </Card>
      {showItems ? (
        <Card>
          <AppText variant="h3">
            {needsItems ? t('issue.whichItems') : t('issue.whichItemsOptional')}
          </AppText>
          {order.items.map((item) => (
            <View key={item.id} style={styles.item}>
              <AppText style={{ flex: 1 }}>
                {item.quantity}× {item.product_name}
                {item.variant_name ? ` (${item.variant_name})` : ''}
              </AppText>
              <QuantityStepper
                value={counts[item.id] ?? 0}
                min={0}
                max={item.quantity}
                label={item.product_name}
                onChange={(q) => setCounts({ ...counts, [item.id]: q })}
              />
            </View>
          ))}
        </Card>
      ) : null}
      <TextField
        label={t('issue.note')}
        placeholder={t('issue.notePlaceholder')}
        value={note}
        onChangeText={setNote}
        multiline
        maxLength={1000}
      />
      {error ? <Alert message={error} /> : null}
      <Button
        title={t('issue.send')}
        onPress={() => void send()}
        loading={sending}
        testID="issue-send"
      />
      <AppText variant="small" muted center>
        {t('issue.next')}
      </AppText>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  body: { padding: theme.spacing.lg, gap: theme.spacing.md },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm },
  item: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
});
