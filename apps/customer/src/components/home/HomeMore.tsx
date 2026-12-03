import { useEffect, useRef } from 'react';
import { Animated, Image, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import type { Combo, ItemDeal, StoreSummary } from '@oyoo/api-client';
import { formatMoney } from '@oyoo/domain';
import { funPalette, palette, theme } from '@oyoo/theme';
import { Alert, AppText, Button, FOOD_PHOTOS, LogoMark, useT } from '@oyoo/ui';
import { Gradient } from './Decor';

const native = Platform.OS !== 'web';
const openStore = (id: string) => router.push({ pathname: '/store/[id]', params: { id } });
const photoFor = (s: StoreSummary, i: number, own?: string | null) =>
  own
    ? { uri: own }
    : s.cover_url
      ? { uri: s.cover_url }
      : FOOD_PHOTOS.plates[i % FOOD_PHOTOS.plates.length]!;

/**
 * Combo deals: a few of a restaurant's items at one price ("1 burger, 1 fries, 1 cold drink"), with
 * what is inside, the deal price next to the separate price and the saving.
 */
export function ComboRow({
  combos,
  stores,
  currency,
}: {
  combos: Combo[];
  stores: Map<string, StoreSummary>;
  currency: string;
}) {
  const t = useT();
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.row}
    >
      {combos.map((c, i) => {
        const store = stores.get(c.store_id);
        const price = formatMoney(c.price, currency);
        const inside = c.items.map((x) => `${x.quantity}× ${x.name}`).join(' · ');
        return (
          <Pressable
            key={c.id}
            onPress={() =>
              router.push({ pathname: '/product/[id]', params: { id: c.id, storeId: c.store_id } })
            }
            accessibilityRole="button"
            accessibilityLabel={`${c.name}, ${store?.name ?? ''}. ${inside}. ${price}`}
            testID={`combo-${c.id}`}
            style={({ pressed }) => [styles.combo, pressed && styles.pressed]}
          >
            <View style={styles.comboPhotoWrap}>
              <Image source={photoFor(store ?? { cover_url: c.image_url } as StoreSummary, i, c.image_url)} style={styles.discountPhoto} />
              <View style={styles.comboTag}>
                <Ionicons name="fast-food" size={12} color={palette.white} />
                <AppText variant="small" color={palette.white} style={styles.ribbonText}>
                  {t('combo.tag')}
                </AppText>
              </View>
              {c.percent > 0 ? (
                <View style={styles.ribbon}>
                  <Gradient colors={funPalette.gradients[4]} />
                  <AppText variant="small" color={palette.white} style={styles.ribbonText}>
                    {t('carousel.off', { percent: c.percent })}
                  </AppText>
                </View>
              ) : null}
            </View>
            <View style={styles.cardBody}>
              <AppText variant="bodyStrong" numberOfLines={1}>
                {c.name}
              </AppText>
              <AppText variant="small" muted numberOfLines={2} style={styles.inside}>
                {inside}
              </AppText>
              <AppText variant="small" muted numberOfLines={1}>
                {store?.name ?? ''}
              </AppText>
              <View style={styles.priceRow}>
                <AppText variant="bodyStrong" color={theme.colors.primaryPressed}>
                  {price}
                </AppText>
                <AppText variant="small" muted style={styles.strike}>
                  {formatMoney(c.list_price, currency)}
                </AppText>
              </View>
            </View>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/**
 * Single dishes on discount ("20% off Chicken Karahi"), separate from deals on a whole menu: photo,
 * discount badge, restaurant, and the new price next to the old one.
 */
export function ItemDealRow({
  items,
  stores,
  currency,
}: {
  items: ItemDeal[];
  stores: Map<string, StoreSummary>;
  currency: string;
}) {
  const t = useT();
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.row}
    >
      {items.map((item, i) => {
        const store = stores.get(item.store_id);
        const price = formatMoney(item.price, currency);
        return (
          <Pressable
            key={item.product_id}
            onPress={() =>
              router.push({
                pathname: '/product/[id]',
                params: { id: item.product_id, storeId: item.store_id },
              })
            }
            accessibilityRole="button"
            accessibilityLabel={`${item.name}, ${store?.name ?? ''}. ${t('carousel.off', { percent: item.percent })}. ${price}`}
            testID={`item-deal-${item.product_id}`}
            style={({ pressed }) => [styles.item, pressed && styles.pressed]}
          >
            <View style={styles.itemPhotoWrap}>
              <Image
                source={item.image_url ? { uri: item.image_url } : FOOD_PHOTOS.plates[i % FOOD_PHOTOS.plates.length]!}
                style={styles.itemPhoto}
              />
              <View style={styles.itemBadge}>
                <Gradient colors={funPalette.gradients[0]} />
                <AppText variant="small" color={palette.white} style={styles.ribbonText}>
                  {t('carousel.off', { percent: item.percent })}
                </AppText>
              </View>
            </View>
            <View style={styles.cardBody}>
              <AppText variant="bodyStrong" numberOfLines={1}>
                {item.name}
              </AppText>
              <AppText variant="small" muted numberOfLines={1}>
                {store?.name ?? ''}
              </AppText>
              <View style={styles.priceRow}>
                <AppText variant="bodyStrong" color={theme.colors.primaryPressed}>
                  {item.has_sizes ? t('storePage.from', { price }) : price}
                </AppText>
                <AppText variant="small" muted style={styles.strike}>
                  {formatMoney(item.list_price, currency)}
                </AppText>
              </View>
            </View>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/** "Homemade Food (Home Chef)": food cooked in home kitchens, with a homemade badge. */
export function HomeChefRow({ stores }: { stores: StoreSummary[] }) {
  const t = useT();
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.row}
    >
      {stores.map((s, i) => (
        <Pressable
          key={s.id}
          onPress={() => openStore(s.id)}
          accessibilityRole="button"
          accessibilityLabel={`${s.name}. ${t('home.homeChefBadge')}`}
          style={({ pressed }) => [styles.chef, pressed && styles.pressed]}
        >
          <Image source={photoFor(s, i + 3)} style={styles.chefPhoto} />
          <View style={styles.chefBadge}>
            <Ionicons name="home" size={12} color={funPalette.tiles[1].fg} />
            <AppText variant="small" color={funPalette.tiles[1].fg} style={styles.badgeText}>
              {t('home.homeChefBadge')}
            </AppText>
          </View>
          {s.logo_url ? (
            <Image source={{ uri: s.logo_url }} style={styles.chefLogo} />
          ) : (
            <View style={[styles.chefLogo, styles.chefLogoBlank]}>
              <Ionicons name="restaurant" size={18} color={theme.colors.primaryPressed} />
            </View>
          )}
          <View style={[styles.cardBody, { paddingTop: theme.spacing.lg }]}>
            <AppText variant="bodyStrong" numberOfLines={1}>
              {s.name}
            </AppText>
            {s.description ? (
              <AppText variant="small" muted numberOfLines={1}>
                {s.description}
              </AppText>
            ) : null}
            <View style={styles.metaRow}>
              <Ionicons name="star" size={12} color={funPalette.star} />
              <AppText variant="small" muted>
                {s.rating_count ? s.rating_avg.toFixed(1) : t('home.new')}
              </AppText>
              <AppText variant="small" muted>
                · {t('home.minutes', { minutes: s.eta_minutes })}
              </AppText>
            </View>
          </View>
        </Pressable>
      ))}
    </ScrollView>
  );
}

/**
 * Shown instead of the home screen until there is a delivery location, so every list is for the
 * place the customer is ordering to.
 */
export function LocationGate({
  signedIn,
  locating,
  notice,
  onLocate,
  onBrowse,
}: {
  signedIn: boolean;
  locating: boolean;
  notice: string | null;
  onLocate: () => void;
  onBrowse: () => void;
}) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(pulse, { toValue: 1, duration: 1600, useNativeDriver: native }),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  return (
    <View style={styles.gate}>
      <View style={[styles.gateTop, { paddingTop: insets.top + theme.spacing.xl }]}>
        <Gradient colors={funPalette.gradients[0]} />
        <Image source={FOOD_PHOTOS.plates[1]!} style={[styles.gatePlate, styles.gatePlateA]} />
        <Image source={FOOD_PHOTOS.plates[3]!} style={[styles.gatePlate, styles.gatePlateB]} />
        <View style={styles.gateLogo}>
          <LogoMark size={72} />
        </View>
        <View style={styles.pinWrap}>
          <Animated.View
            style={[
              styles.pinPulse,
              {
                opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.5, 0] }),
                transform: [
                  { scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 2.2] }) },
                ],
              },
            ]}
          />
          <View style={styles.pin}>
            <Ionicons name="location" size={40} color={palette.brand} />
          </View>
        </View>
      </View>
      <View style={[styles.gateSheet, { paddingBottom: insets.bottom + theme.spacing.xl }]}>
        <AppText variant="h1">{t('home.whereTitle')}</AppText>
        <AppText muted>{t('home.whereBody')}</AppText>
        {notice ? <Alert tone="warning" message={notice} /> : null}
        <Button title={t('home.useLocation')} onPress={onLocate} loading={locating} />
        {signedIn ? (
          <Button
            title={t('home.addAddress')}
            variant="secondary"
            onPress={() => router.push('/addresses/new')}
          />
        ) : (
          <Button
            title={t('home.signInForAddresses')}
            variant="secondary"
            onPress={() => router.push('/sign-in')}
          />
        )}
        {notice ? (
          <Pressable onPress={onBrowse} accessibilityRole="button" style={styles.browse}>
            <AppText variant="bodyStrong" color={theme.colors.primaryPressed}>
              {t('home.browseAll')}
            </AppText>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { paddingHorizontal: theme.spacing.lg, gap: theme.spacing.md, paddingBottom: 4 },
  pressed: { transform: [{ scale: 0.97 }] },
  cardBody: { padding: theme.spacing.md, gap: 2 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  combo: {
    width: 230,
    borderRadius: 20,
    overflow: 'hidden',
    backgroundColor: theme.colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.colors.border,
  },
  comboPhotoWrap: { height: 124 },
  comboTag: {
    position: 'absolute',
    top: theme.spacing.sm,
    left: theme.spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: 3,
    borderRadius: theme.radii.pill,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  inside: { lineHeight: 17 },
  discount: {
    width: 220,
    borderRadius: 20,
    overflow: 'hidden',
    backgroundColor: theme.colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.colors.border,
  },
  discountPhotoWrap: { height: 120 },
  discountPhoto: { width: '100%', height: '100%' },
  ribbon: {
    position: 'absolute',
    left: 0,
    bottom: theme.spacing.md,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: 4,
    borderTopRightRadius: 14,
    borderBottomRightRadius: 14,
    overflow: 'hidden',
  },
  ribbonText: { fontWeight: '800', letterSpacing: 0.5 },
  item: {
    width: 168,
    borderRadius: 20,
    overflow: 'hidden',
    backgroundColor: theme.colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.colors.border,
  },
  itemPhotoWrap: { height: 118 },
  itemPhoto: { width: '100%', height: '100%' },
  itemBadge: {
    position: 'absolute',
    top: theme.spacing.sm,
    left: theme.spacing.sm,
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: 3,
    borderRadius: theme.radii.pill,
    overflow: 'hidden',
  },
  priceRow: { flexDirection: 'row', alignItems: 'baseline', gap: 6, flexWrap: 'wrap' },
  strike: { textDecorationLine: 'line-through' },
  chef: {
    width: 240,
    borderRadius: 20,
    overflow: 'hidden',
    backgroundColor: funPalette.tiles[1].bg,
  },
  chefPhoto: { width: '100%', height: 130 },
  chefBadge: {
    position: 'absolute',
    top: theme.spacing.sm,
    left: theme.spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: 3,
    borderRadius: theme.radii.pill,
    backgroundColor: funPalette.tiles[1].bg,
  },
  badgeText: { fontWeight: '700' },
  chefLogo: {
    position: 'absolute',
    top: 108,
    right: theme.spacing.md,
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 3,
    borderColor: palette.white,
    backgroundColor: palette.white,
  },
  chefLogoBlank: { alignItems: 'center', justifyContent: 'center' },
  gate: { flex: 1, backgroundColor: theme.colors.surface },
  gateTop: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.xl,
    overflow: 'hidden',
  },
  gatePlate: {
    position: 'absolute',
    width: 170,
    height: 170,
    borderRadius: 85,
    borderWidth: 5,
    borderColor: 'rgba(255,255,255,0.8)',
  },
  gatePlateA: { top: -30, right: -50 },
  gatePlateB: { bottom: 10, left: -70 },
  gateLogo: { padding: 5, borderRadius: 999, backgroundColor: palette.white },
  pinWrap: { width: 96, height: 96, alignItems: 'center', justifyContent: 'center' },
  pinPulse: {
    position: 'absolute',
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: palette.white,
  },
  pin: {
    width: 84,
    height: 84,
    borderRadius: 42,
    backgroundColor: palette.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gateSheet: {
    marginTop: -28,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    backgroundColor: theme.colors.surface,
    padding: theme.spacing.xl,
    gap: theme.spacing.md,
  },
  browse: {
    alignSelf: 'center',
    paddingVertical: theme.spacing.sm,
    minHeight: theme.minTouchTarget,
  },
});
