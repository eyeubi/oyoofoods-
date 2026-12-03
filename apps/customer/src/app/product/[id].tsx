import { useEffect, useMemo, useState } from 'react';
import { Alert as NativeAlert, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { getStoreMenu, type MenuProduct, type StoreDetail } from '@oyoo/api-client';
import { estimateUnitPrice, formatMoney, selectionProblems, toggleAddon } from '@oyoo/domain';
import { theme } from '@oyoo/theme';
import {
  Alert,
  AppText,
  Button,
  Divider,
  ErrorState,
  LoadingState,
  QuantityStepper,
  TextField,
  useAuth,
  useT,
} from '@oyoo/ui';
import { useAppState } from '@/state/app';
import { useCart } from '@/state/cart';
import { menuCache } from '@/state/menuCache';

export default function ProductSheet() {
  const { id, storeId } = useLocalSearchParams<{ id: string; storeId: string }>();
  const { client } = useAuth();
  const { currency } = useAppState();
  const cart = useCart();
  const t = useT();
  const [store, setStore] = useState<StoreDetail | null>(menuCache.get(storeId) ?? null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (store) return;
    void getStoreMenu(client, storeId).then((r) => {
      if (r.ok) {
        menuCache.set(r.data);
        setStore(r.data);
      } else setError(r.error);
    });
  }, [client, storeId, store]);

  const product = useMemo<MenuProduct | undefined>(
    () => store?.sections.flatMap((s) => s.products).find((p) => p.id === id),
    [store, id],
  );

  if (error) return <ErrorState message={error} />;
  if (!store) return <LoadingState />;
  if (!product) return <ErrorState message={t('product.gone')} />;
  return <ProductForm store={store} product={product} currency={currency} cart={cart} />;
}

function ProductForm({
  store,
  product,
  currency,
  cart,
}: {
  store: StoreDetail;
  product: MenuProduct;
  currency: string;
  cart: ReturnType<typeof useCart>;
}) {
  const available = product.variants.filter((v) => v.is_available);
  const [variantId, setVariantId] = useState<string | null>(
    available.length === 1 ? available[0]!.id : null,
  );
  const [addonIds, setAddonIds] = useState<string[]>([]);
  const [quantity, setQuantity] = useState(1);
  const [notes, setNotes] = useState('');
  const [showProblems, setShowProblems] = useState(false);
  const t = useT();
  // Keeps the bottom button above the phone's navigation bar (Android draws apps edge to edge).
  const insets = useSafeAreaInsets();

  const selection = { variantId, addonIds };
  const problems = selectionProblems(product, selection);
  if (!store.is_open) problems.unshift(t('product.closed'));
  const unit = estimateUnitPrice(product, selection);
  const maxQty = product.stock_quantity ?? 50;

  function add() {
    if (problems.length) {
      setShowProblems(true);
      return;
    }
    const line = {
      productId: product.id,
      productName: product.name,
      variantId,
      variantName: product.variants.find((v) => v.id === variantId)?.name ?? null,
      addonIds,
      addonNames: product.addon_groups
        .flatMap((g) => g.addons)
        .filter((a) => addonIds.includes(a.id))
        .map((a) => a.name),
      unitPrice: unit,
      quantity,
      notes: notes.trim() || null,
    };
    const target = { id: store.id, name: store.name };
    if (cart.add(target, line) === 'different_store') {
      NativeAlert.alert(
        t('product.newCartTitle'),
        t('product.newCartBody', { current: cart.store?.name ?? '', store: store.name }),
        [
          { text: t('product.keepCart'), style: 'cancel' },
          {
            text: t('product.newCart'),
            style: 'destructive',
            onPress: () => {
              cart.replace(target, line);
              router.back();
            },
          },
        ],
      );
      return;
    }
    router.back();
  }

  return (
    <View style={styles.fill}>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {product.image_url ? (
          <Image source={product.image_url} style={styles.image} contentFit="cover" />
        ) : null}
        <AppText variant="h1">{product.name}</AppText>
        {product.is_combo ? (
          <AppText variant="bodyStrong">
            {product.combo_items.map((x) => `${x.quantity}× ${x.name}`).join(' · ')}
          </AppText>
        ) : null}
        {product.description ? <AppText muted>{product.description}</AppText> : null}
        {product.deal_percent ? (
          <View style={styles.deal}>
            <View style={styles.dealPill}>
              <Ionicons name="pricetag" size={13} color={theme.colors.onPrimary} />
              <AppText variant="small" color={theme.colors.onPrimary} style={styles.dealPillText}>
                {t('carousel.off', { percent: product.deal_percent })}
              </AppText>
            </View>
            {product.variants.length ? null : (
              <>
                <AppText variant="bodyStrong" color={theme.colors.primaryPressed}>
                  {formatMoney(product.price, currency)}
                </AppText>
                <AppText muted style={styles.strike}>
                  {formatMoney(product.list_price, currency)}
                </AppText>
              </>
            )}
          </View>
        ) : null}

        {product.variants.length ? (
          <OptionGroup title={t('product.chooseOption')} subtitle={t('product.required')}>
            {product.variants.map((v) => (
              <OptionRow
                key={v.id}
                kind="radio"
                label={v.name}
                price={formatMoney(v.price, currency)}
                selected={variantId === v.id}
                disabled={!v.is_available}
                onPress={() => setVariantId(v.id)}
              />
            ))}
          </OptionGroup>
        ) : null}

        {product.addon_groups.map((g) => (
          <OptionGroup
            key={g.id}
            title={g.name}
            subtitle={
              g.min_select > 0
                ? g.min_select === g.max_select
                  ? t('product.requiredExact', { n: g.min_select })
                  : t('product.requiredRange', { min: g.min_select, max: g.max_select })
                : t('product.optional', { max: g.max_select })
            }
          >
            {g.addons.map((a) => (
              <OptionRow
                key={a.id}
                kind={g.max_select === 1 ? 'radio' : 'check'}
                label={a.name}
                price={a.price ? `+${formatMoney(a.price, currency)}` : ''}
                selected={addonIds.includes(a.id)}
                disabled={!a.is_available}
                onPress={() => setAddonIds(toggleAddon(product, addonIds, g.id, a.id))}
              />
            ))}
          </OptionGroup>
        ))}

        <TextField
          label={t('product.instructions')}
          value={notes}
          onChangeText={setNotes}
          maxLength={300}
          placeholder={t('product.instructionsPlaceholder')}
          multiline
        />
        <QuantityStepper
          value={quantity}
          onChange={setQuantity}
          max={Math.max(1, Math.min(50, maxQty))}
        />
        {showProblems && problems.length ? <Alert message={problems.join(' ')} /> : null}
      </ScrollView>
      <View style={[styles.footer, { paddingBottom: theme.spacing.lg + insets.bottom }]}>
        <Button
          title={t('product.add', {
            count: quantity,
            amount: formatMoney(unit * quantity, currency),
          })}
          onPress={add}
          disabled={!product.is_available || !store.is_open}
          accessibilityHint={t('product.pricesHint')}
        />
      </View>
    </View>
  );
}

function OptionGroup({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.group} accessibilityRole="radiogroup" accessibilityLabel={title}>
      <Divider />
      <AppText variant="h3">{title}</AppText>
      <AppText variant="small" muted>
        {subtitle}
      </AppText>
      {children}
    </View>
  );
}

function OptionRow({
  kind,
  label,
  price,
  selected,
  disabled,
  onPress,
}: {
  kind: 'radio' | 'check';
  label: string;
  price: string;
  selected: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  const t = useT();
  const icon =
    kind === 'radio'
      ? selected
        ? 'radio-button-on'
        : 'radio-button-off'
      : selected
        ? 'checkbox'
        : 'square-outline';
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole={kind === 'radio' ? 'radio' : 'checkbox'}
      accessibilityState={{ checked: selected, disabled }}
      accessibilityLabel={`${label}${price ? `, ${price}` : ''}${disabled ? `, ${t('product.unavailable')}` : ''}`}
      style={[styles.option, disabled && { opacity: 0.45 }]}
    >
      <Ionicons
        name={icon}
        size={22}
        color={selected ? theme.colors.primary : theme.colors.textMuted}
      />
      <AppText style={{ flex: 1 }}>{label}</AppText>
      <AppText muted>{disabled ? t('product.unavailable') : price}</AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: theme.colors.background },
  body: { padding: theme.spacing.lg, gap: theme.spacing.md },
  deal: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm, flexWrap: 'wrap' },
  dealPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: 3,
    borderRadius: theme.radii.pill,
    backgroundColor: theme.colors.primary,
  },
  dealPillText: { fontWeight: '800' },
  strike: { textDecorationLine: 'line-through' },
  image: { height: 200, borderRadius: theme.radii.lg },
  group: { gap: theme.spacing.xs },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
    minHeight: theme.minTouchTarget,
  },
  footer: {
    padding: theme.spacing.lg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: theme.colors.border,
    backgroundColor: theme.colors.surface,
  },
});
