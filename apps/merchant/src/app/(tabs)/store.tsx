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
  LanguageSwitch,
  LegalLinks,
  Chip,
  Row,
  Screen,
  TextField,
  useAuth,
  useT,
} from '@oyoo/ui';
import { pickAndResizeImage } from '@/lib/media';
import { useCurrentStore } from '@/state/merchant';

const PAUSES = [
  { label: 'store.pause.30', minutes: 30 },
  { label: 'store.pause.60', minutes: 60 },
  { label: 'store.pause.180', minutes: 180 },
];

export default function StoreTab() {
  const { client, signOut } = useAuth();
  const { store, stores, selectStore, refresh, currency, canEditMenu } = useCurrentStore();
  const t = useT();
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
    if (min === null) return setMessage({ tone: 'error', text: t('common.invalidMinOrder') });
    if (!Number.isInteger(prepMinutes) || prepMinutes < 1 || prepMinutes > 180)
      return setMessage({ tone: 'error', text: t('store.invalidPrep') });
    setSaving(true);
    await patch(
      {
        name: name.trim(),
        description: description.trim() || null,
        phone: phone.trim() || null,
        prep_time_minutes: prepMinutes,
        min_order_amount: min,
      },
      t('store.saved'),
    );
    setSaving(false);
  }

  async function upload(kind: 'logo' | 'cover') {
    const uri = await pickAndResizeImage(kind === 'logo' ? [1, 1] : [16, 9]);
    if (!uri) return;
    setUploading(kind);
    const r = await uploadStoreImage(client, store.id, kind, uri);
    if (r.ok)
      await patch(
        kind === 'logo' ? { logo_url: r.data } : { cover_url: r.data },
        t('store.imageUpdated'),
      );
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
            {t('store.reviewing')}
          </AppText>
        ) : null}
        {store.approval_note ? (
          <AppText variant="caption" muted>
            {t('store.adminNote', { note: store.approval_note })}
          </AppText>
        ) : null}
        {!store.service_area_id ? <Alert tone="warning" message={t('store.outsideArea')} /> : null}
        <Button
          title={t('nav.documents')}
          variant="secondary"
          onPress={() => router.push('/store/documents')}
        />
        <Button
          title={t('store.reviewsButton', {
            rating: Number(store.rating_avg).toFixed(1),
            count: store.rating_count,
          })}
          variant="secondary"
          onPress={() => router.push('/store/reviews')}
        />
        {store.role === 'owner' ? (
          <Button
            title={t('nav.team')}
            variant="secondary"
            onPress={() => router.push('/store/team')}
          />
        ) : null}
      </Card>

      <Card>
        <AppText variant="h3">{t('store.accepting')}</AppText>
        <View style={styles.switchRow}>
          <AppText style={{ flex: 1 }}>
            {store.is_open ? t('store.open') : t('store.closed')}
          </AppText>
          <Switch
            value={store.is_open}
            disabled={!canEditMenu}
            onValueChange={(v) => void patch({ is_open: v, temporarily_closed_until: null })}
            trackColor={{ true: theme.colors.primary, false: theme.colors.border }}
            thumbColor={theme.colors.surface}
            accessibilityLabel={t('store.openA11y')}
          />
        </View>
        {paused ? (
          <>
            <Alert
              tone="info"
              message={t('store.pausedUntil', {
                time: new Date(store.temporarily_closed_until!).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                }),
              })}
            />
            <Button
              title={t('store.resume')}
              variant="secondary"
              onPress={() => patch({ temporarily_closed_until: null })}
            />
          </>
        ) : store.is_open && canEditMenu ? (
          <>
            <AppText variant="caption" muted>
              {t('store.pauseHint')}
            </AppText>
            <Row>
              {PAUSES.map((p) => (
                <Chip
                  key={p.minutes}
                  label={t(p.label)}
                  onPress={() =>
                    patch(
                      {
                        temporarily_closed_until: new Date(
                          Date.now() + p.minutes * 60_000,
                        ).toISOString(),
                      },
                      t('store.pausedFor', { duration: t(p.label) }),
                    )
                  }
                />
              ))}
            </Row>
          </>
        ) : null}
        <Button
          title={t('nav.hours')}
          variant="secondary"
          onPress={() => router.push('/store/hours')}
        />
        {canEditMenu ? (
          <Button
            title={t('nav.deal')}
            variant="secondary"
            onPress={() => router.push('/store/deal')}
          />
        ) : null}
      </Card>

      {canEditMenu ? (
        <>
          <Card>
            <AppText variant="h3">{t('store.images')}</AppText>
            <View style={styles.images}>
              <View style={{ alignItems: 'center', gap: theme.spacing.xs }}>
                {store.logo_url ? (
                  <Image source={store.logo_url} style={styles.logo} />
                ) : (
                  <View style={[styles.logo, styles.placeholder]} />
                )}
                <Button
                  title={t('store.logo')}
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
                  title={t('store.cover')}
                  variant="ghost"
                  onPress={() => upload('cover')}
                  loading={uploading === 'cover'}
                />
              </View>
            </View>
          </Card>
          <Card>
            <AppText variant="h3">{t('store.details')}</AppText>
            <TextField label={t('field.name')} value={name} onChangeText={setName} />
            <TextField
              label={t('field.description')}
              value={description}
              onChangeText={setDescription}
              multiline
              maxLength={1000}
            />
            <TextField
              label={t('field.phone')}
              value={phone}
              onChangeText={setPhone}
              keyboardType="phone-pad"
            />
            <TextField
              label={t('store.prepField')}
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
            <AppText variant="small" muted>
              {t('store.addressNote', { address: store.address_line, city: store.city })}
            </AppText>
            <Button title={t('store.saveDetails')} onPress={saveDetails} loading={saving} />
          </Card>
        </>
      ) : null}

      {stores.length > 1 ? (
        <Card>
          <AppText variant="h3">{t('store.yourStores')}</AppText>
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
        title={t('store.registerAnother')}
        variant="ghost"
        onPress={() => router.push('/register-store')}
      />
      <Card>
        <AppText variant="h3">{t('store.settings')}</AppText>
        <LanguageSwitch />
      </Card>
      <Button
        title={t('nav.support')}
        variant="secondary"
        onPress={() => router.push('/support')}
      />
      <Button
        title={t('nav.deleteAccount')}
        variant="ghost"
        onPress={() => router.push('/account-delete')}
      />
      <LegalLinks />
      <Button title={t('common.signOut')} variant="ghost" onPress={signOut} />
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
