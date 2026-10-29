import { useEffect, useState } from 'react';
import { Alert as NativeAlert, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Image } from 'expo-image';
import {
  archiveProduct,
  getStoreMenu,
  listMenuCategories,
  saveProduct,
  uploadStoreImage,
  type MenuCategoryRow,
  type ProductDraft,
} from '@oyoo/api-client';
import { formatMoneyInput, parseMoneyInput } from '@oyoo/domain';
import { theme } from '@oyoo/theme';
import {
  Alert,
  AppText,
  Button,
  Card,
  Chip,
  LoadingState,
  Row,
  TextField,
  useAuth,
} from '@oyoo/ui';
import { pickAndResizeImage } from '@/lib/media';
import { useCurrentStore } from '@/state/merchant';

// Editable form state keeps prices as text; they are parsed to minor units on save.
interface VariantForm {
  id?: string;
  name: string;
  price: string;
  is_available: boolean;
}
interface AddonForm {
  id?: string;
  name: string;
  price: string;
  is_available: boolean;
}
interface GroupForm {
  id?: string;
  name: string;
  min: string;
  max: string;
  addons: AddonForm[];
}

export default function ProductEditor() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { client } = useAuth();
  const { store, currency } = useCurrentStore();
  const [loading, setLoading] = useState(Boolean(id));
  const [categories, setCategories] = useState<MenuCategoryRow[]>([]);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState('');
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [available, setAvailable] = useState(true);
  const [stock, setStock] = useState('');
  const [variants, setVariants] = useState<VariantForm[]>([]);
  const [groups, setGroups] = useState<GroupForm[]>([]);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void listMenuCategories(client, store.id).then((r) => r.ok && setCategories(r.data));
    if (!id) return;
    void getStoreMenu(client, store.id).then((r) => {
      setLoading(false);
      if (!r.ok) return setError(r.error);
      const p = r.data.sections.flatMap((s) => s.products).find((x) => x.id === id);
      if (!p) return setError('This item no longer exists.');
      setName(p.name);
      setDescription(p.description ?? '');
      setPrice(formatMoneyInput(p.price, currency));
      setCategoryId(p.category_id);
      setImageUrl(p.image_url);
      setAvailable(p.is_available);
      setStock(p.stock_quantity === null ? '' : String(p.stock_quantity));
      setVariants(
        p.variants.map((v) => ({
          id: v.id,
          name: v.name,
          price: formatMoneyInput(v.price, currency),
          is_available: v.is_available,
        })),
      );
      setGroups(
        p.addon_groups.map((g) => ({
          id: g.id,
          name: g.name,
          min: String(g.min_select),
          max: String(g.max_select),
          addons: g.addons.map((a) => ({
            id: a.id,
            name: a.name,
            price: formatMoneyInput(a.price, currency),
            is_available: a.is_available,
          })),
        })),
      );
    });
  }, [client, store.id, id, currency]);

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

  function buildDraft(): ProductDraft | string {
    const base = parseMoneyInput(price, currency);
    if (!name.trim()) return 'Enter a name for this item.';
    if (base === null) return 'Enter a valid price.';
    if (stock.trim() && !/^\d+$/.test(stock.trim()))
      return 'Stock must be a whole number, or empty if you do not track stock.';
    const vs: ProductDraft['variants'] = [];
    for (const v of variants) {
      const p = parseMoneyInput(v.price, currency);
      if (!v.name.trim() || p === null) return 'Every option needs a name and a valid price.';
      vs.push({ id: v.id, name: v.name.trim(), price: p, is_available: v.is_available });
    }
    const gs: ProductDraft['addon_groups'] = [];
    for (const g of groups) {
      const min = Number(g.min);
      const max = Number(g.max);
      if (
        !g.name.trim() ||
        !Number.isInteger(min) ||
        !Number.isInteger(max) ||
        max < 1 ||
        min > max ||
        min > g.addons.length
      ) {
        return `Check the extras group "${g.name || 'unnamed'}": it needs a name, max of at least 1, and min not above max or the number of extras.`;
      }
      const as: ProductDraft['addon_groups'][number]['addons'] = [];
      for (const a of g.addons) {
        const p = parseMoneyInput(a.price || '0', currency);
        if (!a.name.trim() || p === null)
          return `Every extra in "${g.name}" needs a name and a valid price (0 is fine).`;
        as.push({ id: a.id, name: a.name.trim(), price: p, is_available: a.is_available });
      }
      gs.push({ id: g.id, name: g.name.trim(), min_select: min, max_select: max, addons: as });
    }
    return {
      id,
      name: name.trim(),
      description: description.trim() || null,
      price: base,
      category_id: categoryId,
      image_url: imageUrl,
      is_available: available,
      stock_quantity: stock.trim() ? Number(stock.trim()) : null,
      variants: vs,
      addon_groups: gs,
    };
  }

  async function save() {
    const draft = buildDraft();
    if (typeof draft === 'string') {
      setError(draft);
      return;
    }
    setSaving(true);
    setError(null);
    const r = await saveProduct(client, store.id, draft);
    setSaving(false);
    if (r.ok) router.back();
    else setError(r.error);
  }

  function archive() {
    NativeAlert.alert(
      'Remove from menu?',
      'Customers will no longer see this item. Past orders are not affected.',
      [
        { text: 'Keep', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            const r = await archiveProduct(client, id!);
            if (r.ok) router.back();
            else setError(r.error);
          },
        },
      ],
    );
  }

  if (loading) return <LoadingState />;

  const updateGroup = (i: number, patch: Partial<GroupForm>) =>
    setGroups(groups.map((g, j) => (j === i ? { ...g, ...patch } : g)));

  return (
    <ScrollView
      style={styles.fill}
      contentContainerStyle={styles.body}
      keyboardShouldPersistTaps="handled"
    >
      {error ? <Alert message={error} /> : null}
      <Card>
        {imageUrl ? <Image source={imageUrl} style={styles.image} contentFit="cover" /> : null}
        <Button
          title={imageUrl ? 'Change photo' : 'Add photo'}
          variant="secondary"
          onPress={chooseImage}
          loading={uploading}
        />
        {imageUrl ? (
          <Button title="Remove photo" variant="ghost" onPress={() => setImageUrl(null)} />
        ) : null}
      </Card>
      <Card>
        <TextField label="Name" value={name} onChangeText={setName} maxLength={120} />
        <TextField
          label="Description (optional)"
          value={description}
          onChangeText={setDescription}
          maxLength={1000}
          multiline
        />
        <TextField
          label={`Price (${currency})`}
          value={price}
          onChangeText={setPrice}
          keyboardType="decimal-pad"
          hint={
            variants.length
              ? 'Shown when no option is chosen; options set their own price.'
              : undefined
          }
        />
        <TextField
          label="Stock (optional)"
          value={stock}
          onChangeText={setStock}
          keyboardType="number-pad"
          hint="Leave empty if you do not track stock."
        />
        <View style={styles.switchRow}>
          <AppText style={{ flex: 1 }}>Available to order</AppText>
          <Switch
            value={available}
            onValueChange={setAvailable}
            trackColor={{ true: theme.colors.primary, false: theme.colors.border }}
            thumbColor={theme.colors.surface}
          />
        </View>
        <AppText variant="caption">Category</AppText>
        <Row>
          <Chip label="None" selected={!categoryId} onPress={() => setCategoryId(null)} />
        </Row>
        <View style={styles.wrap}>
          {categories.map((c) => (
            <Chip
              key={c.id}
              label={c.name}
              selected={categoryId === c.id}
              onPress={() => setCategoryId(c.id)}
            />
          ))}
        </View>
      </Card>

      <Card>
        <AppText variant="h3">Options (e.g. sizes)</AppText>
        <AppText variant="caption" muted>
          If you add options, customers must choose one and its price replaces the base price.
        </AppText>
        {variants.map((v, i) => (
          <View key={v.id ?? `new-${i}`} style={styles.line}>
            <View style={{ flex: 2 }}>
              <TextField
                label="Option"
                value={v.name}
                onChangeText={(t) =>
                  setVariants(variants.map((x, j) => (j === i ? { ...x, name: t } : x)))
                }
              />
            </View>
            <View style={{ flex: 1 }}>
              <TextField
                label="Price"
                value={v.price}
                keyboardType="decimal-pad"
                onChangeText={(t) =>
                  setVariants(variants.map((x, j) => (j === i ? { ...x, price: t } : x)))
                }
              />
            </View>
            <Button
              title="✕"
              variant="ghost"
              fullWidth={false}
              accessibilityHint="Remove option"
              onPress={() => setVariants(variants.filter((_, j) => j !== i))}
            />
          </View>
        ))}
        <Button
          title="Add option"
          variant="secondary"
          onPress={() =>
            setVariants([...variants, { name: '', price: price || '', is_available: true }])
          }
        />
      </Card>

      {groups.map((g, i) => (
        <Card key={g.id ?? `group-${i}`}>
          <TextField
            label="Extras group name"
            value={g.name}
            onChangeText={(t) => updateGroup(i, { name: t })}
            placeholder="e.g. Toppings"
          />
          <View style={styles.line}>
            <View style={{ flex: 1 }}>
              <TextField
                label="Min choices"
                value={g.min}
                keyboardType="number-pad"
                onChangeText={(t) => updateGroup(i, { min: t })}
                hint="0 = optional"
              />
            </View>
            <View style={{ flex: 1 }}>
              <TextField
                label="Max choices"
                value={g.max}
                keyboardType="number-pad"
                onChangeText={(t) => updateGroup(i, { max: t })}
              />
            </View>
          </View>
          {g.addons.map((a, k) => (
            <View key={a.id ?? `addon-${k}`} style={styles.line}>
              <View style={{ flex: 2 }}>
                <TextField
                  label="Extra"
                  value={a.name}
                  onChangeText={(t) =>
                    updateGroup(i, {
                      addons: g.addons.map((x, j) => (j === k ? { ...x, name: t } : x)),
                    })
                  }
                />
              </View>
              <View style={{ flex: 1 }}>
                <TextField
                  label="+ Price"
                  value={a.price}
                  keyboardType="decimal-pad"
                  onChangeText={(t) =>
                    updateGroup(i, {
                      addons: g.addons.map((x, j) => (j === k ? { ...x, price: t } : x)),
                    })
                  }
                />
              </View>
              <Button
                title="✕"
                variant="ghost"
                fullWidth={false}
                accessibilityHint="Remove extra"
                onPress={() => updateGroup(i, { addons: g.addons.filter((_, j) => j !== k) })}
              />
            </View>
          ))}
          <Button
            title="Add extra"
            variant="secondary"
            onPress={() =>
              updateGroup(i, {
                addons: [...g.addons, { name: '', price: '0', is_available: true }],
              })
            }
          />
          <Button
            title="Remove group"
            variant="ghost"
            onPress={() => setGroups(groups.filter((_, j) => j !== i))}
          />
        </Card>
      ))}
      <Button
        title="Add extras group"
        variant="secondary"
        onPress={() => setGroups([...groups, { name: '', min: '0', max: '1', addons: [] }])}
      />

      <Button
        title={id ? 'Save changes' : 'Add to menu'}
        onPress={save}
        loading={saving}
        disabled={uploading}
      />
      {id ? <Button title="Remove from menu" variant="ghost" onPress={archive} /> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: theme.colors.background },
  body: { padding: theme.spacing.lg, gap: theme.spacing.md, paddingBottom: theme.spacing.xxxl },
  image: { height: 180, borderRadius: theme.radii.md },
  switchRow: { flexDirection: 'row', alignItems: 'center', minHeight: theme.minTouchTarget },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm },
  line: { flexDirection: 'row', gap: theme.spacing.sm, alignItems: 'flex-start' },
});
