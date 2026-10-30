import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { updateRiderVehicle } from '@oyoo/api-client';
import { theme } from '@oyoo/theme';
import type { VehicleType } from '@oyoo/types';
import { Alert, AppText, Button, Card, Chip, Screen, TextField, useAuth } from '@oyoo/ui';
import { useRider } from '@/state/rider';

const TYPES: Array<{ value: VehicleType; label: string }> = [
  { value: 'motorbike', label: 'Motorbike' },
  { value: 'scooter', label: 'Scooter' },
  { value: 'bicycle', label: 'Bicycle' },
  { value: 'car', label: 'Car' },
  { value: 'on_foot', label: 'On foot' },
];
const NEEDS_PLATE: VehicleType[] = ['motorbike', 'scooter', 'car'];

export default function Vehicle() {
  const { client, session } = useAuth();
  const { profile, refreshProfile } = useRider();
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
      setError('Choose your vehicle type');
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
        <AppText variant="h3">How do you deliver?</AppText>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
          {TYPES.map((t) => (
            <Chip
              key={t.value}
              label={t.label}
              selected={type === t.value}
              onPress={() => setType(t.value)}
            />
          ))}
        </View>
        {type && NEEDS_PLATE.includes(type) ? (
          <TextField
            label="Plate number"
            value={plate}
            onChangeText={setPlate}
            autoCapitalize="characters"
            placeholder="e.g. LEA-1234"
            maxLength={20}
          />
        ) : null}
      </Card>
      <Button title="Save" onPress={save} loading={saving} />
    </Screen>
  );
}
