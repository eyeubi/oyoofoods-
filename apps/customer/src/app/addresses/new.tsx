import { useState } from 'react';
import { router } from 'expo-router';
import { addAddress } from '@oyoo/api-client';
import { Alert, AppText, Button, Card, Chip, Row, Screen, TextField, useAuth } from '@oyoo/ui';
import { geocoder } from '@/lib/geocoding';
import { locateDevice, useAppState } from '@/state/app';

const LABELS = ['Home', 'Work', 'Other'];

export default function NewAddress() {
  const { client, session } = useAuth();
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
        r.reason === 'denied'
          ? 'Location permission is needed to pin your delivery address. Allow it in your device settings and try again.'
          : 'Could not get your location. Move to an open area and try again.',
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
      setError('Type the street address and city first.');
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
        setError(
          'We could not find that address. Check the spelling or pin your location instead.',
        );
      }
    } catch {
      setError('Address search is not available right now. Pin your location instead.');
    }
    setFinding(false);
  }

  async function save() {
    if (!coords) {
      setError('Pin your location first so the rider can find you.');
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
        <AppText variant="h3">1. Pin your location</AppText>
        <AppText variant="caption" muted>
          Stand at your delivery address and use your device location. We use it to check delivery
          coverage and guide the rider.
        </AppText>
        {coords ? (
          <Alert
            tone={source === 'search' ? 'warning' : 'success'}
            message={
              source === 'search'
                ? `Found from the address you typed (${coords.latitude.toFixed(5)}, ${coords.longitude.toFixed(5)}). This is approximate; add clear directions for the rider.`
                : `Location pinned (${coords.latitude.toFixed(5)}, ${coords.longitude.toFixed(5)}).`
            }
          />
        ) : null}
        <Button
          title={coords ? 'Pin again' : 'Use my current location'}
          variant={coords ? 'secondary' : 'primary'}
          onPress={pinLocation}
          loading={locating}
        />
      </Card>
      <Card>
        <AppText variant="h3">2. Address details</AppText>
        <Row>
          {LABELS.map((l) => (
            <Chip key={l} label={l} selected={label === l} onPress={() => setLabel(l)} />
          ))}
        </Row>
        <TextField
          label="Street address"
          value={line1}
          onChangeText={setLine1}
          autoComplete="street-address"
        />
        <TextField
          label="Apartment, floor, area (optional)"
          value={line2}
          onChangeText={setLine2}
        />
        <TextField
          label="City"
          value={city}
          onChangeText={setCity}
          autoComplete="postal-address-locality"
        />
        {geocoder ? (
          <Button
            title="Not there now? Find this address"
            variant="ghost"
            onPress={findTypedAddress}
            loading={finding}
          />
        ) : null}
        <TextField
          label="Instructions for the rider (optional)"
          value={instructions}
          onChangeText={setInstructions}
          maxLength={500}
          multiline
        />
        <Chip
          label={isDefault ? '✓ Default address' : 'Make default address'}
          selected={isDefault}
          onPress={() => setIsDefault(!isDefault)}
        />
      </Card>
      <Button title="Save address" onPress={save} loading={saving} disabled={!coords} />
    </Screen>
  );
}
