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
} from '@oyoo/ui';
import { deliveryStage } from '@/components/stage';
import { callPhone, formatDistance, openDirections } from '@/lib/links';
import { useRider } from '@/state/rider';

const RELEASE_REASONS = ['Vehicle problem', 'Restaurant closed', 'Wait is too long', 'Emergency'];
const FAIL_REASONS = [
  'Customer not reachable',
  'Wrong address',
  'Customer refused the order',
  'Unsafe location',
];

export default function Delivery() {
  const { work, error } = useRider();
  const [done, setDone] = useState<string | null>(null);
  const active = work?.active ?? null;

  if (done) {
    return (
      <Screen>
        <EmptyState
          title="Delivered!"
          message={`Great job. ${done} is complete and your earnings have been added.`}
          actionLabel="Back to deliveries"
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
          title="No active delivery"
          message="This delivery was completed, cancelled or reassigned."
          actionLabel="Back to deliveries"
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
  const [busy, setBusy] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);
  const [problem, setProblem] = useState(false);
  const [reason, setReason] = useState('');

  const order = active.order;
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
      setCodeError('Enter the 4-digit code');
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
        `${r.data.error ?? 'Wrong code.'}${r.data.attempts_left > 0 ? ` ${r.data.attempts_left} attempts left.` : ''}`,
      );
      setCode('');
      return;
    }
    onDelivered(order.order_number);
    void refreshWork();
  }

  async function reportProblem() {
    if (!reason.trim()) return;
    await step(pickedUp ? 'failed' : 'release', reason.trim());
    setProblem(false);
    setReason('');
  }

  return (
    <Screen scroll>
      {error ? (
        <View>
          <Alert tone="error" message={error} />
          <Button title="Dismiss" variant="ghost" onPress={clearError} />
        </View>
      ) : null}

      <Card style={styles.stageCard}>
        <AppText variant="small" muted>
          {order.order_number} · You earn {formatMoney(active.rider_fee, currency)}
        </AppText>
        <AppText variant="h2">{stage.title}</AppText>
        <AppText muted>{stage.hint}</AppText>
        <Progress pickedUp={pickedUp} onTheWay={order.status === 'on_the_way'} />
      </Card>

      {order.cash_to_collect > 0 ? (
        <Alert
          tone="warning"
          message={`Cash order: collect ${formatMoney(order.cash_to_collect, currency)} from the customer.`}
        />
      ) : (
        <Alert tone="info" message="Paid online. Do not collect any money." />
      )}

      <PlaceCard
        label="PICKUP"
        icon="storefront-outline"
        title={active.store.name}
        address={`${active.store.address_line}, ${active.store.city}`}
        phone={active.store.phone}
        onNavigate={() => openDirections(active.store.latitude, active.store.longitude)}
        highlighted={stage.leg === 'pickup'}
      />
      <PlaceCard
        label="DROP-OFF"
        icon="home-outline"
        title={order.contact_name ?? 'Customer'}
        address={`${order.delivery_address_line}, ${order.delivery_city} · ${formatDistance(order.distance_meters)}`}
        note={order.delivery_instructions}
        phone={order.contact_phone}
        onNavigate={() => openDirections(order.delivery_latitude, order.delivery_longitude)}
        highlighted={stage.leg === 'dropoff'}
      />

      <Card>
        <AppText variant="h3">Items</AppText>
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
              title="I've arrived"
              variant="secondary"
              onPress={() => void step('arrived_at_customer')}
              loading={busy === 'arrived_at_customer'}
            />
          ) : null}
          <TextField
            label="Delivery code from the customer"
            value={code}
            onChangeText={(t) => setCode(t.replace(/\D/g, '').slice(0, 4))}
            keyboardType="number-pad"
            maxLength={4}
            error={codeError}
            placeholder="4 digits"
            testID="delivery-code"
          />
          <Button
            title="Complete delivery"
            onPress={() => void submitCode()}
            loading={busy === 'complete'}
            testID="complete-delivery"
          />
        </Card>
      ) : order.status === 'picked_up' ? (
        <Button
          title="Start delivery"
          onPress={() => void step('on_the_way')}
          loading={busy === 'on_the_way'}
        />
      ) : order.status === 'ready_for_pickup' ? (
        <Button
          title="Confirm pickup"
          onPress={() => void step('picked_up')}
          loading={busy === 'picked_up'}
        />
      ) : active.status === 'accepted' ? (
        <Button
          title="I've arrived at the restaurant"
          onPress={() => void step('arrived_at_store')}
          loading={busy === 'arrived_at_store'}
        />
      ) : (
        <Alert tone="info" message="The restaurant is preparing the order." />
      )}

      {problem ? (
        <Card>
          <AppText variant="h3">
            {pickedUp ? 'Report a problem' : "Can't do this delivery?"}
          </AppText>
          <AppText variant="caption" muted>
            {pickedUp
              ? 'Only report a failed delivery after trying to reach the customer. Support will follow up.'
              : 'The order will be offered to another rider.'}
          </AppText>
          <View style={styles.chips}>
            {(pickedUp ? FAIL_REASONS : RELEASE_REASONS).map((r) => (
              <Chip key={r} label={r} selected={reason === r} onPress={() => setReason(r)} />
            ))}
          </View>
          <TextField label="Reason" value={reason} onChangeText={setReason} maxLength={200} />
          <Row gap="md">
            <View style={{ flex: 1 }}>
              <Button title="Back" variant="ghost" onPress={() => setProblem(false)} />
            </View>
            <View style={{ flex: 1 }}>
              <Button
                title={pickedUp ? 'Report' : 'Release'}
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
          title={pickedUp ? 'Report a problem' : "Can't do this delivery"}
          variant="ghost"
          onPress={() => setProblem(true)}
        />
      )}
    </Screen>
  );
}

function Progress({ pickedUp, onTheWay }: { pickedUp: boolean; onTheWay: boolean }) {
  const steps = [
    { label: 'Pickup', done: pickedUp },
    { label: 'On the way', done: onTheWay },
    { label: 'Delivered', done: false },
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
      {note ? <Alert tone="info" message={`Note: ${note}`} /> : null}
      <Divider />
      <Row gap="md">
        <View style={{ flex: 1 }}>
          <Button title="Directions" variant="secondary" onPress={onNavigate} />
        </View>
        {phone ? (
          <View style={{ flex: 1 }}>
            <Button title="Call" variant="secondary" onPress={() => callPhone(phone)} />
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
