import { useCallback, useEffect, useState } from 'react';
import { Linking, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { getDeliveryStatus, type DeliveryStatus } from '@oyoo/api-client';
import { haversineMeters } from '@oyoo/domain';
import { theme } from '@oyoo/theme';
import { AppText, Button, useAuth } from '@oyoo/ui';

/** How often the rider's position is re-read while the order is out for delivery. */
const POLL_MS = 15_000;

const STAGE: Record<string, string> = {
  accepted: 'is heading to the restaurant',
  arrived_at_store: 'is at the restaurant',
  picked_up: 'has your order and is on the way',
  arrived_at_customer: 'has arrived',
};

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
  const [status, setStatus] = useState<DeliveryStatus | null>(null);
  const [now, setNow] = useState(() => Date.now());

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
        We are finding a rider for your order.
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
            {status.rider_name} {STAGE[status.assignment_status] ?? 'is on the job'}
          </AppText>
          <AppText variant="caption" muted>
            {[
              status.vehicle_type ? status.vehicle_type.replace('_', ' ') : null,
              meters !== null
                ? `${meters < 1000 ? `${Math.round(meters)} m` : `${(meters / 1000).toFixed(1)} km`} from you`
                : null,
              ageSeconds !== null
                ? `updated ${ageSeconds < 60 ? `${ageSeconds}s` : `${Math.round(ageSeconds / 60)} min`} ago`
                : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </AppText>
        </View>
      </View>
      {hasLocation ? (
        <Button
          title="Track on map"
          variant="secondary"
          onPress={() =>
            void Linking.openURL(
              `https://www.google.com/maps/search/?api=1&query=${status.latitude},${status.longitude}`,
            )
          }
        />
      ) : null}
    </View>
  );
}
