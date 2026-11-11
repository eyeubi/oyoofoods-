import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  advanceDelivery,
  completeDelivery,
  type ActiveDelivery,
  type DeliveryStep,
} from '@oyoo/api-client';
import { formatMoney } from '@oyoo/domain';
import { theme } from '@oyoo/theme';
import {
  Alert,
  AppText,
  Button,
  Card,
  Chip,
  Divider,
  EmptyState,
  Row,
  Screen,
  TextField,
  useAuth,
  useT,
  useUnreadOrderMessages,
} from '@oyoo/ui';
import { EN, type RiderKey } from '@/i18n/en';
import { deliveryStage } from '@/components/stage';
import { callPhone, formatDistance, openDirections } from '@/lib/links';
import { useRider } from '@/state/rider';

const RELEASE_REASONS: RiderKey[] = [
  'reason.vehicle',
  'reason.storeClosed',
  'reason.longWait',
  'reason.emergency',
];
const FAIL_REASONS: RiderKey[] = [
  'reason.unreachable',
  'reason.wrongAddress',
  'reason.refused',
  'reason.unsafe',
];

export default function Delivery() {
  const { work, error } = useRider();
  const t = useT();
  const [done, setDone] = useState<string | null>(null);
  const active = work?.active ?? null;

  if (done) {
    return (
      <Screen>
        <EmptyState
          title={t('delivery.delivered')}
          message={t('delivery.deliveredBody', { number: done })}
          actionLabel={t('delivery.backToList')}
          onAction={() => router.back()}
        />
      </Screen>
    );
  }
  if (!active) {
    return (
      <Screen>
        {error ? <Alert tone="error" message={error} /> : null}
        <EmptyState
          title={t('delivery.noneActive')}
          message={t('delivery.noneActiveBody')}
          actionLabel={t('delivery.backToList')}
          onAction={() => router.back()}
        />
      </Screen>
    );
  }
  return <ActiveDeliveryView active={active} onDelivered={setDone} />;
}

function ActiveDeliveryView({
  active,
  onDelivered,
}: {
  active: ActiveDelivery;
  onDelivered: (orderNumber: string) => void;
}) {
  const { client } = useAuth();
  const { apply, error, clearError, refreshWork } = useRider();
  const t = useT();
  const [busy, setBusy] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);
  const [problem, setProblem] = useState(false);
  const [reason, setReason] = useState('');

  const order = active.order;
  const unread = useUnreadOrderMessages(order.id);
  const stage = deliveryStage(active);
  const pickedUp = order.status === 'picked_up' || order.status === 'on_the_way';
  const currency = order.currency;

  async function step(s: DeliveryStep, why?: string) {
    setBusy(s);
    await apply(advanceDelivery(client, active.id, s, why));
    setBusy(null);
  }

  async function submitCode() {
    if (!/^\d{4}$/.test(code.trim())) {
      setCodeError(t('delivery.enterCode'));
      return;
    }
    setBusy('complete');
    setCodeError(null);
    const r = await completeDelivery(client, active.id, code.trim());
    setBusy(null);
    if (!r.ok) {
      setCodeError(r.error);
      return;
    }
    if (!r.data.ok) {
      setCodeError(
        `${r.data.error ?? t('delivery.wrongCode')}${r.data.attempts_left > 0 ? ` ${t('delivery.attemptsLeft', { count: r.data.attempts_left })}` : ''}`,
      );
      setCode('');
      return;
    }
    onDelivered(order.order_number);
    void refreshWork();
  }

  async function reportProblem() {
    if (!reason.trim()) return;
    // A preset reason goes to support and the admin dashboard in English, whatever the app language.
    const preset = [...RELEASE_REASONS, ...FAIL_REASONS].find((r) => t(r) === reason);
    await step(pickedUp ? 'failed' : 'release', preset ? EN[preset] : reason.trim());
    setProblem(false);
    setReason('');
  }

  return (
    <Screen scroll>
      {error ? (
        <View>
          <Alert tone="error" message={error} />
          <Button title={t('common.dismiss')} variant="ghost" onPress={clearError} />
        </View>
      ) : null}

      <Card style={styles.stageCard}>
        <AppText variant="small" muted>
          {t('delivery.youEarn', {
            number: order.order_number,
            amount: formatMoney(active.rider_fee, currency),
          })}
        </AppText>
        {active.tip > 0 ? (
          <AppText variant="small" color={theme.colors.success}>
            {t('delivery.tip', { amount: formatMoney(active.tip, currency) })}
          </AppText>
        ) : null}
        <AppText variant="h2">{t(stage.title)}</AppText>
        <AppText muted>{t(stage.hint)}</AppText>
        <Progress pickedUp={pickedUp} onTheWay={order.status === 'on_the_way'} />
      </Card>

      {order.cash_to_collect > 0 ? (
        <Alert
          tone="warning"
          message={t('offer.cashOrder', { amount: formatMoney(order.cash_to_collect, currency) })}
        />
      ) : (
        <Alert tone="info" message={t('delivery.paidOnline')} />
      )}

      <PlaceCard
        label={t('delivery.pickup')}
        icon="storefront-outline"
        title={active.store.name}
        address={`${active.store.address_line}, ${active.store.city}`}
        phone={active.store.phone}
        onNavigate={() => openDirections(active.store.latitude, active.store.longitude)}
        highlighted={stage.leg === 'pickup'}
      />
      <PlaceCard
        label={t('delivery.dropoff')}
        icon="home-outline"
        title={order.contact_name ?? t('delivery.customer')}
        address={`${order.delivery_address_line}, ${order.delivery_city} · ${formatDistance(order.distance_meters)}`}
        note={order.delivery_instructions}
        phone={order.contact_phone}
        onNavigate={() => openDirections(order.delivery_latitude, order.delivery_longitude)}
        highlighted={stage.leg === 'dropoff'}
      />
      <Button
        title={
          unread > 0
            ? `${t('chat.openCustomer')} · ${t('chat.unread', { count: unread })}`
            : t('chat.openCustomer')
        }
        variant={unread > 0 ? 'primary' : 'secondary'}
        onPress={() => router.push({ pathname: '/chat/[id]', params: { id: order.id } })}
        testID="message-customer"
      />

      <Card>
        <AppText variant="h3">{t('delivery.items')}</AppText>
        {order.items.map((item, i) => (
          <View key={i}>
            <AppText>
              {item.quantity} × {item.name}
              {item.variant ? ` (${item.variant})` : ''}
            </AppText>
            {item.addons.length ? (
              <AppText variant="caption" muted>
                + {item.addons.join(', ')}
              </AppText>
            ) : null}
          </View>
        ))}
      </Card>

      {/* Next action */}
      {order.status === 'on_the_way' ? (
        <Card>
          {active.status !== 'arrived_at_customer' ? (
            <Button
              title={t('delivery.arrived')}
              variant="secondary"
              onPress={() => void step('arrived_at_customer')}
              loading={busy === 'arrived_at_customer'}
            />
          ) : null}
          <TextField
            label={t('delivery.codeLabel')}
            value={code}
            onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, 4))}
            keyboardType="number-pad"
            maxLength={4}
            error={codeError}
            placeholder={t('delivery.codePlaceholder')}
            testID="delivery-code"
          />
          <Button
            title={t('delivery.complete')}
            onPress={() => void submitCode()}
            loading={busy === 'complete'}
            testID="complete-delivery"
          />
        </Card>
      ) : order.status === 'picked_up' ? (
        <Button
          title={t('delivery.startTrip')}
          onPress={() => void step('on_the_way')}
          loading={busy === 'on_the_way'}
        />
      ) : order.status === 'ready_for_pickup' ? (
        <Button
          title={t('delivery.confirmPickup')}
          onPress={() => void step('picked_up')}
          loading={busy === 'picked_up'}
        />
      ) : active.status === 'accepted' ? (
        <Button
          title={t('delivery.arrivedAtStore')}
          onPress={() => void step('arrived_at_store')}
          loading={busy === 'arrived_at_store'}
        />
      ) : (
        <Alert tone="info" message={t('delivery.preparing')} />
      )}

      {problem ? (
        <Card>
          <AppText variant="h3">
            {pickedUp ? t('delivery.reportProblem') : t('delivery.cantDo')}
          </AppText>
          <AppText variant="caption" muted>
            {pickedUp ? t('delivery.failHint') : t('delivery.releaseHint')}
          </AppText>
          <View style={styles.chips}>
            {(pickedUp ? FAIL_REASONS : RELEASE_REASONS).map((r) => (
              <Chip
                key={r}
                label={t(r)}
                selected={reason === t(r)}
                onPress={() => setReason(t(r))}
              />
            ))}
          </View>
          <TextField
            label={t('delivery.reason')}
            value={reason}
            onChangeText={setReason}
            maxLength={200}
          />
          <Row gap="md">
            <View style={{ flex: 1 }}>
              <Button title={t('common.back')} variant="ghost" onPress={() => setProblem(false)} />
            </View>
            <View style={{ flex: 1 }}>
              <Button
                title={pickedUp ? t('delivery.report') : t('delivery.release')}
                variant="danger"
                disabled={!reason.trim()}
                loading={busy === 'failed' || busy === 'release'}
                onPress={() => void reportProblem()}
              />
            </View>
          </Row>
        </Card>
      ) : (
        <Button
          title={pickedUp ? t('delivery.reportProblem') : t('delivery.cantDoButton')}
          variant="ghost"
          onPress={() => setProblem(true)}
        />
      )}
    </Screen>
  );
}

function Progress({ pickedUp, onTheWay }: { pickedUp: boolean; onTheWay: boolean }) {
  const t = useT();
  const steps = [
    { label: t('progress.pickup'), done: pickedUp },
    { label: t('progress.onTheWay'), done: onTheWay },
    { label: t('progress.delivered'), done: false },
  ];
  return (
    <View style={styles.progress} accessibilityRole="progressbar">
      {steps.map((s) => (
        <View key={s.label} style={styles.progressStep}>
          <View
            style={[
              styles.progressBar,
              { backgroundColor: s.done ? theme.colors.success : theme.colors.border },
            ]}
          />
          <AppText variant="small" muted={!s.done}>
            {s.label}
          </AppText>
        </View>
      ))}
    </View>
  );
}

function PlaceCard({
  label,
  icon,
  title,
  address,
  note,
  phone,
  onNavigate,
  highlighted,
}: {
  label: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  title: string;
  address: string;
  note?: string | null;
  phone: string | null;
  onNavigate: () => void;
  highlighted: boolean;
}) {
  const t = useT();
  return (
    <Card style={highlighted ? styles.highlighted : undefined}>
      <AppText variant="small" muted>
        {label}
      </AppText>
      <Row gap="md">
        <Ionicons name={icon} size={24} color={theme.colors.primary} />
        <View style={{ flex: 1 }}>
          <AppText variant="bodyStrong">{title}</AppText>
          <AppText variant="caption" muted>
            {address}
          </AppText>
        </View>
      </Row>
      {note ? <Alert tone="info" message={t('delivery.note', { note })} /> : null}
      <Divider />
      <Row gap="md">
        <View style={{ flex: 1 }}>
          <Button title={t('delivery.directions')} variant="secondary" onPress={onNavigate} />
        </View>
        {phone ? (
          <View style={{ flex: 1 }}>
            <Button
              title={t('delivery.call')}
              variant="secondary"
              onPress={() => callPhone(phone)}
            />
          </View>
        ) : null}
      </Row>
    </Card>
  );
}

const styles = StyleSheet.create({
  stageCard: { borderColor: theme.colors.primary, borderWidth: 2 },
  highlighted: { borderColor: theme.colors.text, borderWidth: 1.5 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm },
  progress: { flexDirection: 'row', gap: theme.spacing.sm },
  progressStep: { flex: 1, gap: theme.spacing.xs },
  progressBar: { height: 6, borderRadius: 3 },
});
