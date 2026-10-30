import { useState } from 'react';
import { router } from 'expo-router';
import * as Location from 'expo-location';
import { registerStore } from '@oyoo/api-client';
import { parseMoneyInput } from '@oyoo/domain';
import { Alert, AppText, Button, Card, Logo, Screen, TextField, useAuth } from '@oyoo/ui';
import { Invitations } from '@/components/Invitations';
import { useMerchant } from '@/state/merchant';

export default function RegisterStore() {
  const { client, signOut } = useAuth();
  const { refresh, selectStore, stores, currency } = useMerchant();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [phone, setPhone] = useState('');
  const [addressLine, setAddressLine] = useState('');
  const [city, setCity] = useState('');
  const [prep, setPrep] = useState('20');
  const [minOrder, setMinOrder] = useState('0');
  const [coords, setCoords] = useState<{ latitude: number; longitude: number } | null>(null);
  const [locating, setLocating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function pin() {
    setLocating(true);
    setError(null);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        setError(
          'Location permission is needed to pin your restaurant. Allow it in settings and try again.',
        );
        return;
      }
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      setCoords({ latitude: pos.coords.latitude, longitude: pos.coords.longitude });
      const [place] = await Location.reverseGeocodeAsync(pos.coords).catch(() => []);
      if (place) {
        if (!addressLine)
          setAddressLine(
            [place.streetNumber, place.street ?? place.name].filter(Boolean).join(' '),
          );
        if (!city) setCity(place.city ?? place.subregion ?? '');
      }
    } catch {
      setError('Could not get your location. Please try again.');
    } finally {
      setLocating(false);
    }
  }

  async function submit() {
    setError(null);
    if (!coords) {
      setError(
        'Pin your restaurant location first. Stand at the restaurant entrance and tap "Use my current location".',
      );
      return;
    }
    const minOrderAmount = parseMoneyInput(minOrder || '0', currency);
    if (minOrderAmount === null) {
      setError('Enter a valid minimum order amount.');
      return;
    }
    setSaving(true);
    const r = await registerStore(client, {
      name,
      description: description || null,
      phone: phone.trim() || null,
      addressLine,
      city,
      latitude: coords.latitude,
      longitude: coords.longitude,
      prepTimeMinutes: Number(prep) || 20,
      minOrderAmount,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    });
    setSaving(false);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    await refresh();
    selectStore(r.data);
    router.replace('/');
  }

  return (
    <Screen scroll>
      {!stores.length ? <Logo size={56} subtitle="Merchant" /> : null}
      <Invitations />
      <AppText variant="h1">Tell us about your restaurant</AppText>
      <AppText muted>
        After you register, our team reviews your store. You can build your menu while you wait;
        customers see it once you are approved.
      </AppText>
      {error ? <Alert message={error} /> : null}
      <Card>
        <TextField label="Restaurant name" value={name} onChangeText={setName} />
        <TextField
          label="Short description"
          value={description}
          onChangeText={setDescription}
          maxLength={1000}
          multiline
        />
        <TextField
          label="Contact phone"
          value={phone}
          onChangeText={setPhone}
          keyboardType="phone-pad"
          hint="International format, e.g. +923001234567"
        />
      </Card>
      <Card>
        <AppText variant="h3">Location</AppText>
        {coords ? (
          <Alert
            tone="success"
            message={`Pinned at ${coords.latitude.toFixed(5)}, ${coords.longitude.toFixed(5)}`}
          />
        ) : (
          <AppText variant="caption" muted>
            Stand at your restaurant and use your device location so riders can find you.
          </AppText>
        )}
        <Button
          title={coords ? 'Pin again' : 'Use my current location'}
          variant={coords ? 'secondary' : 'primary'}
          onPress={pin}
          loading={locating}
        />
        <TextField label="Street address" value={addressLine} onChangeText={setAddressLine} />
        <TextField label="City" value={city} onChangeText={setCity} />
      </Card>
      <Card>
        <TextField
          label="Usual preparation time (minutes)"
          value={prep}
          onChangeText={setPrep}
          keyboardType="number-pad"
        />
        <TextField
          label={`Minimum order (${currency})`}
          value={minOrder}
          onChangeText={setMinOrder}
          keyboardType="decimal-pad"
        />
      </Card>
      <Button title="Submit for review" onPress={submit} loading={saving} />
      {!stores.length ? (
        <>
          <Button title="Sign out" variant="ghost" onPress={signOut} />
          <Button
            title="Delete account"
            variant="ghost"
            onPress={() => router.push('/account-delete')}
          />
        </>
      ) : null}
    </Screen>
  );
}
