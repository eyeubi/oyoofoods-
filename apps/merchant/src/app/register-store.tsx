import { useState } from 'react';
import { router } from 'expo-router';
import * as Location from 'expo-location';
import { registerStore } from '@oyoo/api-client';
import { parseMoneyInput } from '@oyoo/domain';
import { Alert, AppText, Button, Card, Logo, Screen, TextField, useAuth, useT } from '@oyoo/ui';
import { Invitations } from '@/components/Invitations';
import { useMerchant } from '@/state/merchant';

export default function RegisterStore() {
  const { client, signOut } = useAuth();
  const { refresh, selectStore, stores, currency } = useMerchant();
  const t = useT();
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
        setError(t('register.locationPermission'));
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
      setError(t('register.locationFailed'));
    } finally {
      setLocating(false);
    }
  }

  async function submit() {
    setError(null);
    if (!coords) {
      setError(t('register.pinFirst'));
      return;
    }
    const minOrderAmount = parseMoneyInput(minOrder || '0', currency);
    if (minOrderAmount === null) {
      setError(t('common.invalidMinOrder'));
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
      {!stores.length ? <Logo size={56} subtitle={t('app.label')} /> : null}
      <Invitations />
      <AppText variant="h1">{t('register.title')}</AppText>
      <AppText muted>{t('register.intro')}</AppText>
      {error ? <Alert message={error} /> : null}
      <Card>
        <TextField label={t('register.name')} value={name} onChangeText={setName} />
        <TextField
          label={t('register.shortDescription')}
          value={description}
          onChangeText={setDescription}
          maxLength={1000}
          multiline
        />
        <TextField
          label={t('register.contactPhone')}
          value={phone}
          onChangeText={setPhone}
          keyboardType="phone-pad"
          hint={t('auth.phoneHint')}
        />
      </Card>
      <Card>
        <AppText variant="h3">{t('register.location')}</AppText>
        {coords ? (
          <Alert
            tone="success"
            message={t('register.pinned', {
              lat: coords.latitude.toFixed(5),
              lng: coords.longitude.toFixed(5),
            })}
          />
        ) : (
          <AppText variant="caption" muted>
            {t('register.locationHint')}
          </AppText>
        )}
        <Button
          title={coords ? t('register.pinAgain') : t('register.useLocation')}
          variant={coords ? 'secondary' : 'primary'}
          onPress={pin}
          loading={locating}
        />
        <TextField label={t('register.street')} value={addressLine} onChangeText={setAddressLine} />
        <TextField label={t('register.city')} value={city} onChangeText={setCity} />
      </Card>
      <Card>
        <TextField
          label={t('register.prep')}
          value={prep}
          onChangeText={setPrep}
          keyboardType="number-pad"
        />
        <TextField
          label={t('field.minOrder', { currency })}
          value={minOrder}
          onChangeText={setMinOrder}
          keyboardType="decimal-pad"
        />
      </Card>
      <Button title={t('register.submit')} onPress={submit} loading={saving} />
      {!stores.length ? (
        <>
          <Button title={t('common.signOut')} variant="ghost" onPress={signOut} />
          <Button
            title={t('nav.deleteAccount')}
            variant="ghost"
            onPress={() => router.push('/account-delete')}
          />
        </>
      ) : null}
    </Screen>
  );
}
