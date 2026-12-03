import { useEffect, useMemo, useState } from 'react';
import { Alert as NativeAlert, Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import {
  deleteCombo,
  getStoreMenu,
  saveCombo,
  uploadStoreImage,
  type MenuProduct,
} from '@oyoo/api-client';
import { formatMoney, formatMoneyInput, parseMoneyInput } from '@oyoo/domain';
import { theme } from '@oyoo/theme';
import { Alert, AppText, Button, Card, LoadingState, TextField, useAuth, useT } from '@oyoo/ui';
import { pickAndResizeImage } from '@/lib/media';
import { useCurrentStore } from '@/state/merchant';

/** Items that can go in a deal: plain items, without sizes or required extras. */
const canBundle = (p: MenuProduct) =>
  !p.is_combo &&
  !p.variants.some((v) => v.is_available) &&
  !p.addon_groups.some((g) => g.min_select > 0);

/**
 * A combo deal: a few of the restaurant's items together at one price ("1 burger, 1 fries,
 * 1 cold drink"). Customers see it under Deals with the saving against the items bought separately.
 */
export default function ComboEditor() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { client } = useAuth();
  const { store, currency } = useCurrentStore();
  const t = useT();
  const [items, setItems] = useState<MenuProduct[] | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState('');
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [available, setAvailable] = useState(true);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void getStoreMenu(client, store.id).then((r) => {
      if (!r.ok) {
        setItems([]);
        return setError(r.error);
      }
      const all = r.data.sections.flatMap((s) => s.products);
      setItems(all.filter(canBundle));
      if (!id) return;
      const c = all.find((p) => p.id === id);
      if (!c) return setError(t('combo.missing'));
      setName(c.name);
      setDescription(c.description ?? '');
      setPrice(formatMoneyInput(c.price, currency));
      setImageUrl(c.image_url);
      setAvailable(c.is_available);
      setQty(Object.fromEntries(c.combo_items.map((x) => [x.product_id, x.quantity])));
    });
  }, [client, store.id, id, currency, t]);

  const chosen = useMemo(
    () => (items ?? []).filter((p) => (qty[p.id] ?? 0) > 0),
    [items, qty],
  );
  // The items bought separately, at their menu price (before any single-item discount).
  const separate = chosen.reduce((n, p) => n + p.list_price * qty[p.id]!, 0);
  const units = chosen.reduce((n, p) => n + qty[p.id]!, 0);
  const dealPrice = parseMoneyInput(price, currency);
  const percent =
    dealPrice !== null && separate > dealPrice
      ? Math.round(((separate - dealPrice) / separate) * 100)
      : null;

  const step = (productId: string, by: number) =>
    setQty((q) => {
      const n = Math.max(0, Math.min(20, (q[productId] ?? 0) + by));
      const next = { ...q };
      if (n) next[productId] = n;
      else delete next[productId];
      return next;
    });

  async function chooseImage() {
    setError(null);
    const uri = await pickAndResizeImage([4, 3]);
    if (!uri) return;
    setUploading(true);
    const r = await uploadStoreImage(client, store.id, 'products', uri);
    setUploading(false);
    if (r.ok) setImageUrl(r.data);
    else setError(r.error);
  }

  async function save() {
    if (!name.trim()) return setError(t('combo.needName'));
    if (units < 2) return setError(t('combo.needItems'));
    if (dealPrice === null) return setError(t('combo.needPrice'));
    if (dealPrice >= separate) return setError(t('combo.tooDear'));
    setSaving(true);
    setError(null);
    const r = await saveCombo(client, store.id, {
      id,
      name: name.trim(),
      description: description.trim() || null,
      image_url: imageUrl,
      price: dealPrice,
      is_available: available,
      items: chosen.map((p) => ({ product_id: p.id, quantity: qty[p.id]! })),
    });
    setSaving(false);
    if (r.ok) router.back();
    else setError(r.error);
  }

  function remove() {
    NativeAlert.alert(t('combo.removeTitle'), t('combo.removeBody'), [
      { text: t('common.keep'), style: 'cancel' },
      {
        text: t('common.remove'),
        style: 'destructive',
        onPress: async () => {
          const r = await deleteCombo(client, id!);
          if (r.ok) router.back();
          else setError(r.error);
        },
      },
    ]);
  }

  if (!items) return <LoadingState />;

  return (
    <ScrollView
      style={styles.fill}
      contentContainerStyle={styles.body}
      keyboardShouldPersistTaps="handled"
    >
      {error ? <Alert message={error} /> : null}
      <Card>
        <AppText variant="caption" muted>
          {t('combo.hint')}
        </AppText>
        {imageUrl ? <Image source={imageUrl} style={styles.image} contentFit="cover" /> : null}
        <Button
          title={imageUrl ? t('product.changePhoto') : t('product.addPhoto')}
          variant="secondary"
          onPress={chooseImage}
          loading={uploading}
        />
        <TextField
          label={t('combo.name')}
          value={name}
          onChangeText={setName}
          maxLength={120}
          placeholder={t('combo.namePlaceholder')}
        />
        <TextField
          label={t('product.descriptionOptional')}
          value={description}
          onChangeText={setDescription}
          maxLength={1000}
          multiline
        />
      </Card>

      <Card>
        <AppText variant="h3">{t('combo.items')}</AppText>
        <AppText variant="caption" muted>
          {t('combo.itemsHint')}
        </AppText>
        {items.length === 0 ? <AppText muted>{t('combo.noItems')}</AppText> : null}
        {items.map((p) => {
          const n = qty[p.id] ?? 0;
          return (
            <View key={p.id} style={[styles.item, n > 0 && styles.itemOn]}>
              <View style={{ flex: 1 }}>
                <AppText variant="bodyStrong" numberOfLines={1}>
                  {p.name}
                </AppText>
                <AppText variant="small" muted>
                  {formatMoney(p.list_price, currency)}
                </AppText>
              </View>
              {n > 0 ? (
                <Pressable
                  onPress={() => step(p.id, -1)}
                  accessibilityRole="button"
                  accessibilityLabel={t('combo.less', { name: p.name })}
                  hitSlop={8}
                >
                  <Ionicons name="remove-circle-outline" size={28} color={theme.colors.primary} />
                </Pressable>
              ) : null}
              {n > 0 ? (
                <AppText variant="bodyStrong" style={styles.count}>
                  {n}
                </AppText>
              ) : null}
              <Pressable
                onPress={() => step(p.id, 1)}
                accessibilityRole="button"
                accessibilityLabel={t('combo.more', { name: p.name })}
                hitSlop={8}
              >
                <Ionicons name="add-circle" size={28} color={theme.colors.primary} />
              </Pressable>
            </View>
          );
        })}
      </Card>

      <Card>
        <AppText>
          {t('combo.separate', { price: formatMoney(separate, currency) })}
        </AppText>
        <TextField
          label={t('combo.price', { currency })}
          value={price}
          onChangeText={setPrice}
          keyboardType="decimal-pad"
        />
        {percent !== null ? (
          <AppText variant="bodyStrong" color={theme.colors.primaryPressed}>
            {t('combo.saving', { percent })}
          </AppText>
        ) : null}
        <View style={styles.switchRow}>
          <AppText style={{ flex: 1 }}>{t('combo.available')}</AppText>
          <Switch
            value={available}
            onValueChange={setAvailable}
            trackColor={{ true: theme.colors.primary, false: theme.colors.border }}
            thumbColor={theme.colors.surface}
          />
        </View>
      </Card>

      <Button
        title={id ? t('product.save') : t('combo.create')}
        onPress={save}
        loading={saving}
        disabled={uploading}
      />
      {id ? <Button title={t('combo.remove')} variant="ghost" onPress={remove} /> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: theme.colors.background },
  body: { padding: theme.spacing.lg, gap: theme.spacing.md, paddingBottom: theme.spacing.xxxl },
  image: { height: 180, borderRadius: theme.radii.md },
  switchRow: { flexDirection: 'row', alignItems: 'center', minHeight: theme.minTouchTarget },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    padding: theme.spacing.sm,
    borderRadius: theme.radii.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  itemOn: { borderColor: theme.colors.primary },
  count: { minWidth: 20, textAlign: 'center' },
});
