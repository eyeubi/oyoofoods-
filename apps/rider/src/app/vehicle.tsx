import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { updateRiderVehicle } from '@oyoo/api-client';
import { theme } from '@oyoo/theme';
import type { VehicleType } from '@oyoo/types';
import { Alert, AppText, Button, Card, Chip, Screen, TextField, useAuth, useT } from '@oyoo/ui';
import { useRider } from '@/state/rider';

const TYPES: VehicleType[] = ['motorbike', 'scooter', 'bicycle', 'car', 'on_foot'];
const NEEDS_PLATE: VehicleType[] = ['motorbike', 'scooter', 'car'];

export default function Vehicle() {
  const { client, session } = useAuth();
  const { profile, refreshProfile } = useRider();
  const t = useT();
  const [type, setType] = useState<VehicleType | null>(profile?.vehicle_type ?? null);
  const [plate, setPlate] = useState(profile?.vehicle_plate ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (profile) {
      setType(profile.vehicle_type);
      setPlate(profile.vehicle_plate ?? '');
    }
  }, [profile]);

  async function save() {
    if (!type) {
      setError(t('vehicle.choose'));
      return;
    }
    setSaving(true);
    setError(null);
    const r = await updateRiderVehicle(client, session!.user.id, {
      vehicleType: type,
      vehiclePlate: NEEDS_PLATE.includes(type) ? plate : undefined,
    });
    setSaving(false);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    await refreshProfile();
    router.back();
  }

  return (
    <Screen scroll>
      {error ? <Alert tone="error" message={error} /> : null}
      <Card>
        <AppText variant="h3">{t('vehicle.how')}</AppText>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
          {TYPES.map((v) => (
            <Chip
              key={v}
              label={t(`vehicle.${v}`)}
              selected={type === v}
              onPress={() => setType(v)}
            />
          ))}
        </View>
        {type && NEEDS_PLATE.includes(type) ? (
          <TextField
            label={t('vehicle.plate')}
            value={plate}
            onChangeText={setPlate}
            autoCapitalize="characters"
            placeholder={t('vehicle.platePlaceholder')}
            maxLength={20}
          />
        ) : null}
      </Card>
      <Button title={t('common.save')} onPress={save} loading={saving} />
    </Screen>
  );
}
