import { useCallback, useEffect, useState } from 'react';
import { Linking, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { getDeliveryStatus, type DeliveryStatus } from '@oyoo/api-client';
import { haversineMeters, travelMinutes } from '@oyoo/domain';
import { theme } from '@oyoo/theme';
import { AppText, Button, useAuth, useT, useUnreadOrderMessages } from '@oyoo/ui';

/** How often the rider's position is re-read while the order is out for delivery. */
const POLL_MS = 15_000;

/** Assignment statuses with their own sentence; anything else reads "is on the job". */
const STAGES = ['accepted', 'arrived_at_store', 'picked_up', 'arrived_at_customer'];

/**
 * Shows the assigned rider and their distance from the delivery address. A map view needs a
 * maps API key (see docs/API_INTEGRATIONS.md); until then "Track on map" opens the phone's maps
 * app at the rider's last reported position.
 */
export function RiderTracker({
  orderId,
  destination,
}: {
  orderId: string;
  destination: { latitude: number; longitude: number };
}) {
  const { client } = useAuth();
  const t = useT();
  const [status, setStatus] = useState<DeliveryStatus | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const unread = useUnreadOrderMessages(orderId);

  const load = useCallback(async () => {
    const r = await getDeliveryStatus(client, orderId);
    if (r.ok) setStatus(r.data);
    setNow(Date.now());
  }, [client, orderId]);

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), POLL_MS);
    return () => clearInterval(t);
  }, [load]);

  if (!status) {
    return (
      <AppText variant="small" muted>
        {t('rider.finding')}
      </AppText>
    );
  }

  const hasLocation = status.latitude !== null && status.longitude !== null;
  const meters = hasLocation
    ? haversineMeters(
        status.latitude!,
        status.longitude!,
        destination.latitude,
        destination.longitude,
      )
    : null;
  const ageSeconds = status.location_updated_at
    ? Math.max(0, Math.round((now - new Date(status.location_updated_at).getTime()) / 1000))
    : null;

  return (
    <View style={{ gap: theme.spacing.sm }}>
      <View style={{ flexDirection: 'row', gap: theme.spacing.md, alignItems: 'center' }}>
        <Ionicons name="bicycle" size={28} color={theme.colors.primary} />
        <View style={{ flex: 1 }}>
          <AppText variant="bodyStrong">
            {t(
              STAGES.includes(status.assignment_status)
                ? `rider.stage.${status.assignment_status}`
                : 'rider.stage.other',
              { name: status.rider_name },
            )}
          </AppText>
          <AppText variant="caption" muted>
            {[
              status.vehicle_type ? t(`vehicle.${status.vehicle_type}`) : null,
              meters !== null
                ? t('rider.distance', {
                    distance:
                      meters < 1000
                        ? `${Math.round(meters)} m`
                        : `${(meters / 1000).toFixed(1)} km`,
                  })
                : null,
              meters !== null &&
              status.assignment_status === 'picked_up' &&
              ageSeconds !== null &&
              ageSeconds <= 180
                ? t('rider.minutesAway', { n: Math.max(1, travelMinutes(meters)) })
                : null,
              ageSeconds !== null
                ? t('rider.updated', {
                    age:
                      ageSeconds < 60
                        ? t('rider.seconds', { n: ageSeconds })
                        : t('rider.minutes', { n: Math.round(ageSeconds / 60) }),
                  })
                : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </AppText>
        </View>
      </View>
      {hasLocation ? (
        <Button
          title={t('rider.track')}
          variant="secondary"
          onPress={() =>
            void Linking.openURL(
              `https://www.google.com/maps/search/?api=1&query=${status.latitude},${status.longitude}`,
            )
          }
        />
      ) : null}
      <Button
        title={
          unread > 0
            ? `${t('chat.openRider')} · ${t('chat.unread', { count: unread })}`
            : t('chat.openRider')
        }
        variant={unread > 0 ? 'primary' : 'secondary'}
        onPress={() => router.push({ pathname: '/chat/[id]', params: { id: orderId } })}
        testID="message-rider"
      />
    </View>
  );
}
