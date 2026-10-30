import { useEffect, useState } from 'react';
import { StyleSheet, Switch, View } from 'react-native';
import { router } from 'expo-router';
import { Image } from 'expo-image';
import { updateStore, uploadStoreImage, type StorePatch } from '@oyoo/api-client';
import { formatMoneyInput, parseMoneyInput } from '@oyoo/domain';
import { theme } from '@oyoo/theme';
import {
  Alert,
  ApprovalBadge,
  AppText,
  Button,
  Card,
  LegalLinks,
  Chip,
  Row,
  Screen,
  TextField,
  useAuth,
} from '@oyoo/ui';
import { pickAndResizeImage } from '@/lib/media';
import { useCurrentStore } from '@/state/merchant';

const PAUSES = [
  { label: '30 min', minutes: 30 },
  { label: '1 hour', minutes: 60 },
  { label: '3 hours', minutes: 180 },
];

export default function StoreTab() {
  const { client, signOut } = useAuth();
  const { store, stores, selectStore, refresh, currency, canEditMenu } = useCurrentStore();
  const [name, setName] = useState(store.name);
  const [description, setDescription] = useState(store.description ?? '');
  const [phone, setPhone] = useState(store.phone ?? '');
  const [prep, setPrep] = useState(String(store.prep_time_minutes));
  const [minOrder, setMinOrder] = useState(formatMoneyInput(store.min_order_amount, currency));
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState<'logo' | 'cover' | null>(null);

  useEffect(() => {
    setName(store.name);
    setDescription(store.description ?? '');
    setPhone(store.phone ?? '');
    setPrep(String(store.prep_time_minutes));
    setMinOrder(formatMoneyInput(store.min_order_amount, currency));
  }, [store, currency]);

  async function patch(p: StorePatch, success?: string) {
    setMessage(null);
    const r = await updateStore(client, store.id, p);
    if (r.ok) {
      await refresh();
      if (success) setMessage({ tone: 'success', text: success });
    } else setMessage({ tone: 'error', text: r.error });
    return r.ok;
  }

  async function saveDetails() {
    const min = parseMoneyInput(minOrder || '0', currency);
    const prepMinutes = Number(prep);
    if (min === null)
      return setMessage({ tone: 'error', text: 'Enter a valid minimum order amount.' });
    if (!Number.isInteger(prepMinutes) || prepMinutes < 1 || prepMinutes > 180)
      return setMessage({ tone: 'error', text: 'Preparation time must be 1–180 minutes.' });
    setSaving(true);
    await patch(
      {
        name: name.trim(),
        description: description.trim() || null,
        phone: phone.trim() || null,
        prep_time_minutes: prepMinutes,
        min_order_amount: min,
      },
      'Store details saved.',
    );
    setSaving(false);
  }

  async function upload(kind: 'logo' | 'cover') {
    const uri = await pickAndResizeImage(kind === 'logo' ? [1, 1] : [16, 9]);
    if (!uri) return;
    setUploading(kind);
    const r = await uploadStoreImage(client, store.id, kind, uri);
    if (r.ok)
      await patch(kind === 'logo' ? { logo_url: r.data } : { cover_url: r.data }, 'Image updated.');
    else setMessage({ tone: 'error', text: r.error });
    setUploading(null);
  }

  const paused =
    store.temporarily_closed_until && new Date(store.temporarily_closed_until) > new Date();

  return (
    <Screen scroll>
      {message ? <Alert tone={message.tone} message={message.text} /> : null}

      <Card>
        <Row>
          <AppText variant="h2" style={{ flex: 1 }}>
            {store.name}
          </AppText>
          <ApprovalBadge status={store.status} />
        </Row>
        {store.status === 'pending' ? (
          <AppText variant="caption" muted>
            Our team is reviewing your store. Upload your business documents to speed this up.
          </AppText>
        ) : null}
        {store.approval_note ? (
          <AppText variant="caption" muted>
            Note from Oyoo Foods: {store.approval_note}
          </AppText>
        ) : null}
        {!store.service_area_id ? (
          <Alert
            tone="warning"
            message="Your location is outside our current delivery areas, so customers cannot order from you yet."
          />
        ) : null}
        <Button
          title="Business documents"
          variant="secondary"
          onPress={() => router.push('/store/documents')}
        />
        <Button
          title={`Reviews · ${Number(store.rating_avg).toFixed(1)} ★ (${store.rating_count})`}
          variant="secondary"
          onPress={() => router.push('/store/reviews')}
        />
        {store.role === 'owner' ? (
          <Button title="Team" variant="secondary" onPress={() => router.push('/store/team')} />
        ) : null}
      </Card>

      <Card>
        <AppText variant="h3">Accepting orders</AppText>
        <View style={styles.switchRow}>
          <AppText style={{ flex: 1 }}>
            {store.is_open ? 'Open — receiving orders' : 'Closed — not receiving orders'}
          </AppText>
          <Switch
            value={store.is_open}
            disabled={!canEditMenu}
            onValueChange={(v) => void patch({ is_open: v, temporarily_closed_until: null })}
            trackColor={{ true: theme.colors.primary, false: theme.colors.border }}
            thumbColor={theme.colors.surface}
            accessibilityLabel="Store open"
          />
        </View>
        {paused ? (
          <>
            <Alert
              tone="info"
              message={`Paused until ${new Date(store.temporarily_closed_until!).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.`}
            />
            <Button
              title="Resume now"
              variant="secondary"
              onPress={() => patch({ temporarily_closed_until: null })}
            />
          </>
        ) : store.is_open && canEditMenu ? (
          <>
            <AppText variant="caption" muted>
              Busy? Pause new orders for a while:
            </AppText>
            <Row>
              {PAUSES.map((p) => (
                <Chip
                  key={p.minutes}
                  label={p.label}
                  onPress={() =>
                    patch(
                      {
                        temporarily_closed_until: new Date(
                          Date.now() + p.minutes * 60_000,
                        ).toISOString(),
                      },
                      `Paused for ${p.label}.`,
                    )
                  }
                />
              ))}
            </Row>
          </>
        ) : null}
        <Button
          title="Opening hours"
          variant="secondary"
          onPress={() => router.push('/store/hours')}
        />
      </Card>

      {canEditMenu ? (
        <>
          <Card>
            <AppText variant="h3">Images</AppText>
            <View style={styles.images}>
              <View style={{ alignItems: 'center', gap: theme.spacing.xs }}>
                {store.logo_url ? (
                  <Image source={store.logo_url} style={styles.logo} />
                ) : (
                  <View style={[styles.logo, styles.placeholder]} />
                )}
                <Button
                  title="Logo"
                  variant="ghost"
                  fullWidth={false}
                  onPress={() => upload('logo')}
                  loading={uploading === 'logo'}
                />
              </View>
              <View style={{ flex: 1, gap: theme.spacing.xs }}>
                {store.cover_url ? (
                  <Image source={store.cover_url} style={styles.cover} />
                ) : (
                  <View style={[styles.cover, styles.placeholder]} />
                )}
                <Button
                  title="Cover photo"
                  variant="ghost"
                  onPress={() => upload('cover')}
                  loading={uploading === 'cover'}
                />
              </View>
            </View>
          </Card>
          <Card>
            <AppText variant="h3">Store details</AppText>
            <TextField label="Name" value={name} onChangeText={setName} />
            <TextField
              label="Description"
              value={description}
              onChangeText={setDescription}
              multiline
              maxLength={1000}
            />
            <TextField
              label="Phone"
              value={phone}
              onChangeText={setPhone}
              keyboardType="phone-pad"
            />
            <TextField
              label="Preparation time (minutes)"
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
            <AppText variant="small" muted>
              {store.address_line}, {store.city}. To move your store location, contact support.
            </AppText>
            <Button title="Save details" onPress={saveDetails} loading={saving} />
          </Card>
        </>
      ) : null}

      {stores.length > 1 ? (
        <Card>
          <AppText variant="h3">Your stores</AppText>
          <View style={styles.wrap}>
            {stores.map((s) => (
              <Chip
                key={s.id}
                label={s.name}
                selected={s.id === store.id}
                onPress={() => selectStore(s.id)}
              />
            ))}
          </View>
        </Card>
      ) : null}
      <Button
        title="Register another store"
        variant="ghost"
        onPress={() => router.push('/register-store')}
      />
      <Button title="Help & support" variant="secondary" onPress={() => router.push('/support')} />
      <Button
        title="Delete account"
        variant="ghost"
        onPress={() => router.push('/account-delete')}
      />
      <LegalLinks />
      <Button title="Sign out" variant="ghost" onPress={signOut} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  switchRow: { flexDirection: 'row', alignItems: 'center', minHeight: theme.minTouchTarget },
  images: { flexDirection: 'row', gap: theme.spacing.md },
  logo: { width: 80, height: 80, borderRadius: theme.radii.md },
  cover: { height: 80, borderRadius: theme.radii.md },
  placeholder: { backgroundColor: theme.colors.primarySoft },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm },
});
