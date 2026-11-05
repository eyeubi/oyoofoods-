import { useState } from 'react';
import { router } from 'expo-router';
import { addAddress } from '@oyoo/api-client';
import {
  Alert,
  AppText,
  Button,
  Card,
  Chip,
  Row,
  Screen,
  TextField,
  useAuth,
  useT,
} from '@oyoo/ui';
import { addressLabel } from '@/i18n/helpers';
import { geocoder } from '@/lib/geocoding';
import { locateDevice, useAppState } from '@/state/app';

const LABELS = ['Home', 'Work', 'Other'];

export default function NewAddress() {
  const { client, session } = useAuth();
  const t = useT();
  const { refreshAddresses, selectAddress, addresses } = useAppState();
  const [coords, setCoords] = useState<{
    latitude: number;
    longitude: number;
    accuracy: number | null;
  } | null>(null);
  const [label, setLabel] = useState('Home');
  const [line1, setLine1] = useState('');
  const [line2, setLine2] = useState('');
  const [city, setCity] = useState('');
  const [instructions, setInstructions] = useState('');
  const [isDefault, setIsDefault] = useState(addresses.length === 0);
  const [locating, setLocating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [finding, setFinding] = useState(false);
  const [source, setSource] = useState<'gps' | 'search' | null>(null);

  async function pinLocation() {
    setLocating(true);
    setError(null);
    const r = await locateDevice();
    if (!r.ok) {
      setLocating(false);
      setError(
        r.reason === 'denied' ? t('addresses.permissionDenied') : t('addresses.locateFailed'),
      );
      return;
    }
    setCoords({ latitude: r.latitude, longitude: r.longitude, accuracy: null });
    setSource('gps');
    // Best-effort prefill from the geocoder. The user can edit everything.
    try {
      const place = await geocoder?.reverse({ latitude: r.latitude, longitude: r.longitude });
      if (place) {
        if (!line1 && place.line1) setLine1(place.line1);
        if (!line2 && place.area) setLine2(place.area);
        if (!city && place.city) setCity(place.city);
      }
    } catch {
      // Prefill is optional.
    }
    setLocating(false);
  }

  /** For when the customer is not at the address: find the typed address instead. */
  async function findTypedAddress() {
    if (!geocoder || !line1.trim() || !city.trim()) {
      setError(t('addresses.typeFirst'));
      return;
    }
    setFinding(true);
    setError(null);
    try {
      const point = await geocoder.search([line1, line2, city].filter(Boolean).join(', '));
      if (point) {
        setCoords({ ...point, accuracy: null });
        setSource('search');
      } else {
        setError(t('addresses.notFound'));
      }
    } catch {
      setError(t('addresses.searchUnavailable'));
    }
    setFinding(false);
  }

  async function save() {
    if (!coords) {
      setError(t('addresses.pinFirst'));
      return;
    }
    setSaving(true);
    setError(null);
    const r = await addAddress(client, session!.user.id, {
      label,
      line1,
      line2: line2 || null,
      city,
      latitude: coords.latitude,
      longitude: coords.longitude,
      instructions: instructions || null,
      isDefault,
    });
    setSaving(false);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    await refreshAddresses();
    selectAddress(r.data.id);
    router.back();
  }

  return (
    <Screen scroll>
      {error ? <Alert message={error} /> : null}
      <Card>
        <AppText variant="h3">{t('addresses.step1')}</AppText>
        <AppText variant="caption" muted>
          {t('addresses.step1Body')}
        </AppText>
        {coords ? (
          <Alert
            tone={source === 'search' ? 'warning' : 'success'}
            message={
              source === 'search'
                ? t('addresses.foundApprox', {
                    coords: `${coords.latitude.toFixed(5)}, ${coords.longitude.toFixed(5)}`,
                  })
                : t('addresses.pinned', {
                    coords: `${coords.latitude.toFixed(5)}, ${coords.longitude.toFixed(5)}`,
                  })
            }
          />
        ) : null}
        <Button
          title={coords ? t('addresses.pinAgain') : t('home.useLocation')}
          variant={coords ? 'secondary' : 'primary'}
          onPress={pinLocation}
          loading={locating}
        />
      </Card>
      <Card>
        <AppText variant="h3">{t('addresses.step2')}</AppText>
        <Row>
          {LABELS.map((l) => (
            <Chip
              key={l}
              label={addressLabel(t, l)}
              selected={label === l}
              onPress={() => setLabel(l)}
            />
          ))}
        </Row>
        <TextField
          label={t('addresses.street')}
          value={line1}
          onChangeText={setLine1}
          autoComplete="street-address"
        />
        <TextField label={t('addresses.line2')} value={line2} onChangeText={setLine2} />
        <TextField
          label={t('addresses.city')}
          value={city}
          onChangeText={setCity}
          autoComplete="postal-address-locality"
        />
        {geocoder ? (
          <Button
            title={t('addresses.findTyped')}
            variant="ghost"
            onPress={findTypedAddress}
            loading={finding}
          />
        ) : null}
        <TextField
          label={t('addresses.instructions')}
          value={instructions}
          onChangeText={setInstructions}
          maxLength={500}
          multiline
        />
        <Chip
          label={isDefault ? t('addresses.isDefault') : t('addresses.makeDefaultAddress')}
          selected={isDefault}
          onPress={() => setIsDefault(!isDefault)}
        />
      </Card>
      <Button title={t('addresses.save')} onPress={save} loading={saving} disabled={!coords} />
    </Screen>
  );
}
