import { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { respondToOffer, type DeliveryOffer } from '@oyoo/api-client';
import { formatMoney } from '@oyoo/domain';
import { theme } from '@oyoo/theme';
import { Alert, AppText, Button, Card, Divider, EmptyState, Row, useAuth } from '@oyoo/ui';
import { deliveryStage } from '@/components/stage';
import { formatDistance } from '@/lib/links';
import { useRider } from '@/state/rider';

export default function Deliveries() {
  const { work, profile, error, switching, setOnline, refreshWork, clearError } = useRider();
  const [refreshing, setRefreshing] = useState(false);

  useFocusEffect(
    useCallback(() => {
      void refreshWork();
    }, [refreshWork]),
  );

  const online = work?.is_online ?? false;
  const active = work?.active ?? null;
  const offer = work?.offer ?? null;

  return (
    <ScrollView
      style={{ backgroundColor: theme.colors.background }}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={async () => {
            setRefreshing(true);
            await refreshWork();
            setRefreshing(false);
          }}
        />
      }
    >
      <Card style={online ? styles.onlineCard : undefined}>
        <Row gap="md">
          <View style={{ flex: 1 }}>
            <AppText variant="h3">{online ? 'You are online' : 'You are offline'}</AppText>
            <AppText variant="caption" muted>
              {online
                ? active
                  ? 'Finish your current delivery to get new offers.'
                  : 'Waiting for delivery offers near you.'
                : 'Go online to start receiving delivery offers.'}
            </AppText>
          </View>
          <Switch
            value={online}
            disabled={switching || !work}
            onValueChange={(v) => void setOnline(v)}
            trackColor={{ true: theme.colors.success, false: theme.colors.border }}
            thumbColor={theme.colors.surface}
            accessibilityLabel={online ? 'Go offline' : 'Go online'}
          />
        </Row>
      </Card>

      {error ? (
        <View>
          <Alert tone="error" message={error} />
          <Button title="Dismiss" variant="ghost" onPress={clearError} />
        </View>
      ) : null}

      {profile && !profile.vehicle_type ? (
        <Card>
          <AppText>Add your vehicle details before going online.</AppText>
          <Button title="Add vehicle" variant="secondary" onPress={() => router.push('/vehicle')} />
        </Card>
      ) : null}

      {offer ? <OfferCard offer={offer} /> : null}

      {active ? (
        <Card>
          <AppText variant="small" muted>
            CURRENT DELIVERY · {active.order.order_number}
          </AppText>
          <AppText variant="h3">{deliveryStage(active).title}</AppText>
          <AppText muted>
            {active.store.name} → {active.order.delivery_city}
          </AppText>
          <Button title="Open delivery" onPress={() => router.push('/delivery')} />
        </Card>
      ) : null}

      {!offer && !active && online ? (
        <EmptyState
          title="No offers yet"
          message="Stay in busy areas near restaurants. New offers appear here and your phone will vibrate."
        />
      ) : null}
    </ScrollView>
  );
}

function OfferCard({ offer }: { offer: DeliveryOffer }) {
  const { client } = useAuth();
  const { apply, refreshWork } = useRider();
  const [busy, setBusy] = useState<'accept' | 'decline' | null>(null);
  const seconds = useCountdown(offer.expires_at);

  useEffect(() => {
    if (seconds === 0) void refreshWork();
  }, [seconds, refreshWork]);

  async function respond(accept: boolean) {
    setBusy(accept ? 'accept' : 'decline');
    const ok = await apply(respondToOffer(client, offer.id, accept));
    setBusy(null);
    if (ok && accept) router.push('/delivery');
  }

  return (
    <Card style={styles.offerCard}>
      <Row>
        <Ionicons name="flash" size={20} color={theme.colors.primary} />
        <AppText variant="bodyStrong" style={{ flex: 1 }}>
          New delivery offer
        </AppText>
        <AppText
          variant="bodyStrong"
          color={seconds <= 10 ? theme.colors.error : theme.colors.text}
          accessibilityLabel={`${seconds} seconds left`}
        >
          {seconds}s
        </AppText>
      </Row>
      <AppText variant="display" color={theme.colors.primaryPressed}>
        {formatMoney(offer.rider_fee, offer.currency)}
      </AppText>
      <Divider />
      <Leg
        icon="storefront-outline"
        title={offer.store.name}
        detail={`${offer.store.address_line}${
          offer.pickup_distance_meters != null
            ? ` · ${formatDistance(offer.pickup_distance_meters)} away`
            : ''
        }`}
      />
      <Leg
        icon="location-outline"
        title={`Drop-off in ${offer.dropoff_city}`}
        detail={`${formatDistance(offer.distance_meters)} from the restaurant · ${offer.item_count} item${offer.item_count === 1 ? '' : 's'}`}
      />
      {offer.cash_to_collect > 0 ? (
        <Alert
          tone="warning"
          message={`Cash order: collect ${formatMoney(offer.cash_to_collect, offer.currency)} from the customer.`}
        />
      ) : null}
      <Row gap="md">
        <View style={{ flex: 1 }}>
          <Button
            title="Decline"
            variant="secondary"
            onPress={() => void respond(false)}
            loading={busy === 'decline'}
            disabled={busy !== null}
          />
        </View>
        <View style={{ flex: 2 }}>
          <Button
            title="Accept"
            onPress={() => void respond(true)}
            loading={busy === 'accept'}
            disabled={busy !== null || seconds === 0}
            testID="accept-offer"
          />
        </View>
      </Row>
    </Card>
  );
}

function Leg({
  icon,
  title,
  detail,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  title: string;
  detail: string;
}) {
  return (
    <View style={styles.leg}>
      <Ionicons name={icon} size={22} color={theme.colors.textMuted} />
      <View style={{ flex: 1 }}>
        <AppText variant="bodyStrong">{title}</AppText>
        <AppText variant="caption" muted>
          {detail}
        </AppText>
      </View>
    </View>
  );
}

const secondsUntil = (iso: string) =>
  Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 1000));

function useCountdown(until: string): number {
  const [seconds, setSeconds] = useState(() => secondsUntil(until));
  useEffect(() => {
    setSeconds(secondsUntil(until));
    const t = setInterval(() => setSeconds(secondsUntil(until)), 1000);
    return () => clearInterval(t);
  }, [until]);
  return seconds;
}

const styles = StyleSheet.create({
  content: { padding: theme.spacing.lg, gap: theme.spacing.lg },
  onlineCard: { borderColor: theme.colors.success, borderWidth: 2 },
  offerCard: { borderColor: theme.colors.primary, borderWidth: 2 },
  leg: { flexDirection: 'row', gap: theme.spacing.md, alignItems: 'flex-start' },
});
