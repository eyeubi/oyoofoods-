import { useEffect, useMemo, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import type { StoreCategory, StoreDeal, StoreSummary } from '@oyoo/api-client';
import { formatMoney } from '@oyoo/domain';
import { funPalette, palette, theme } from '@oyoo/theme';
import { AppText, FOOD_PHOTOS, useT } from '@oyoo/ui';
import Svg, { Rect } from 'react-native-svg';
import { Gradient, PopIn } from './Decor';

const isImage = (icon: string | null) => !!icon && /^https?:\/\//.test(icon);

/** Category slugs of the main products on the home screen (opened by the four big tiles). */
export const MART_CATEGORY = 'oyoo-mart';
export const GROCERY_CATEGORY = 'grocery';
export const HEALTH_CATEGORY = 'health-beauty';
export const HOME_CHEF_CATEGORY = 'home-chef';
/** Shops rather than restaurants: kept out of the food mood row and the restaurant lists. */
export const SHOP_CATEGORIES = new Set([MART_CATEGORY, GROCERY_CATEGORY, HEALTH_CATEGORY]);

type TileArt = 'food' | 'mart' | 'grocery' | 'health';

/**
 * The four main products of the app, side by side under the header: Food, Oyoo Mart (Oyoo's own
 * store, in brand orange), Grocery, and Health & Beauty.
 */
export function ServiceTiles() {
  const t = useT();
  const open = (category: string | null) =>
    category ? router.push({ pathname: '/search', params: { category } }) : router.push('/search');
  const tiles: Array<{ key: TileArt; label: string; sub: string; onPress: () => void }> = [
    {
      key: 'food',
      label: t('home.svc.food'),
      sub: t('home.svc.foodSub'),
      onPress: () => open(null),
    },
    {
      key: 'mart',
      label: t('home.svc.mart'),
      sub: t('home.svc.martSub'),
      onPress: () => open(MART_CATEGORY),
    },
    {
      key: 'grocery',
      label: t('home.svc.grocery'),
      sub: t('home.svc.grocerySub'),
      onPress: () => open(GROCERY_CATEGORY),
    },
    {
      key: 'health',
      label: t('home.svc.health'),
      sub: t('home.svc.healthSub'),
      onPress: () => open(HEALTH_CATEGORY),
    },
  ];
  return (
    <View style={styles.services}>
      {tiles.map((tile, i) => (
        <PopIn key={tile.key} delay={80 + i * 70} style={{ flex: 1 }}>
          <Pressable
            onPress={tile.onPress}
            accessibilityRole="button"
            accessibilityLabel={`${tile.label}. ${tile.sub}`}
            style={({ pressed }) => [styles.tile, pressed && { transform: [{ scale: 0.95 }] }]}
          >
            <View style={[styles.tileCard, { backgroundColor: TILE_BG[tile.key] }]}>
              {tile.key === 'mart' ? <Gradient colors={funPalette.gradients[0]} /> : null}
              <View style={styles.tileGlow} />
              <TileArtwork kind={tile.key} />
            </View>
            <AppText
              variant="small"
              center
              numberOfLines={2}
              style={styles.tileLabel}
              color={tile.key === 'mart' ? theme.colors.primaryPressed : theme.colors.text}
            >
              {tile.label}
            </AppText>
          </Pressable>
        </PopIn>
      ))}
    </View>
  );
}

const TILE_BG: Record<TileArt, string> = {
  food: funPalette.tiles[0].bg,
  mart: palette.brand,
  grocery: funPalette.tiles[2].bg,
  health: funPalette.tiles[5].bg,
};

function TileArtwork({ kind }: { kind: TileArt }) {
  if (kind === 'food') return <Image source={FOOD_PHOTOS.services.food} style={styles.tilePhoto} />;
  if (kind === 'health') return <HealthBeautyArt />;
  const items = kind === 'mart' ? FOOD_PHOTOS.mart.slice(0, 3) : FOOD_PHOTOS.grocery.slice(0, 3);
  return (
    <View style={styles.stack}>
      <Image source={items[0]!} style={[styles.stackItem, { left: 0, top: 10 }]} />
      <Image source={items[1]!} style={[styles.stackItem, { right: 0, top: 0 }]} />
      <Image source={items[2]!} style={[styles.stackItem, { left: 12, bottom: -2 }]} />
    </View>
  );
}

/** A pump bottle, a cream jar and a lipstick, drawn for the Health & Beauty tile. */
function HealthBeautyArt() {
  return (
    <Svg width={62} height={58} viewBox="0 0 62 58">
      <Rect x="9" y="4" width="8" height="5" rx="1.5" fill="#B42318" />
      <Rect x="4" y="8" width="11" height="3" rx="1.5" fill="#B42318" />
      <Rect x="8.5" y="9" width="9" height="6" fill="#E0566B" />
      <Rect x="4" y="15" width="18" height="38" rx="6" fill="#F47C8E" />
      <Rect x="7" y="27" width="12" height="12" rx="3" fill="#FFFFFF" opacity={0.85} />
      <Rect x="44" y="12" width="9" height="12" rx="2" fill="#B42318" />
      <Rect x="43" y="22" width="11" height="31" rx="3" fill="#FFB020" />
      <Rect x="43" y="33" width="11" height="3" fill="#FFFFFF" opacity={0.6} />
      <Rect x="22" y="33" width="24" height="6" rx="3" fill="#FFD1D8" />
      <Rect x="23" y="38" width="22" height="16" rx="5" fill="#FFFFFF" />
      <Rect x="27" y="43" width="14" height="5" rx="2.5" fill="#F47C8E" />
    </Svg>
  );
}

/** Food categories as round photos in a row, like a menu of moods. */
export function CategoryPhotos({ categories }: { categories: StoreCategory[] }) {
  const t = useT();
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.catRow}
    >
      {categories
        // Food moods only: shops and home chefs have their own places on the home screen.
        .filter((c) => !SHOP_CATEGORIES.has(c.slug) && c.slug !== HOME_CHEF_CATEGORY)
        .map((c, i) => {
          const photo =
            FOOD_PHOTOS.categories[c.slug] ?? (isImage(c.icon) ? { uri: c.icon! } : null);
          const tone = funPalette.tiles[i % funPalette.tiles.length]!;
          return (
            <Pressable
              key={c.id}
              onPress={() => router.push({ pathname: '/search', params: { category: c.slug } })}
              accessibilityRole="button"
              accessibilityLabel={t('home.categoryA11y', { name: c.name })}
              style={({ pressed }) => [styles.cat, pressed && { transform: [{ scale: 0.93 }] }]}
            >
              <View style={[styles.catCircle, { backgroundColor: tone.bg }]}>
                {photo ? (
                  <Image source={photo} style={styles.catPhoto} />
                ) : (
                  <AppText variant="h2" color={tone.fg}>
                    {c.name.charAt(0)}
                  </AppText>
                )}
              </View>
              <AppText variant="small" center numberOfLines={1} style={styles.catLabel}>
                {c.name}
              </AppText>
            </Pressable>
          );
        })}
    </ScrollView>
  );
}

/** Big promotional cards for restaurants running a deal: "20% off" with the restaurant's food. */
export function DealCards({
  stores,
  deals,
  currency,
}: {
  stores: StoreSummary[];
  deals: Map<string, StoreDeal>;
  currency: string;
}) {
  const t = useT();
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.dealRow}
    >
      {stores.map((s, i) => {
        const deal = deals.get(s.id)!;
        const percent = Math.round(deal.percent_bps / 100);
        const colors = funPalette.gradients[i % funPalette.gradients.length]!;
        return (
          <PopIn key={s.id} delay={i * 80}>
            <Pressable
              onPress={() => router.push({ pathname: '/store/[id]', params: { id: s.id } })}
              accessibilityRole="button"
              accessibilityLabel={t('home.dealA11y', { percent, store: s.name })}
              style={({ pressed }) => [styles.deal, pressed && { transform: [{ scale: 0.98 }] }]}
            >
              <Gradient colors={colors} />
              <View style={styles.dealText}>
                <AppText style={styles.dealBig}>{t('home.dealUpTo', { percent })}</AppText>
                <AppText variant="bodyStrong" color={palette.white} numberOfLines={1}>
                  {s.name}
                </AppText>
                {deal.min_subtotal > 0 ? (
                  <AppText variant="small" color="rgba(255,255,255,0.9)" numberOfLines={1}>
                    {t('home.dealMin', { amount: formatMoney(deal.min_subtotal, currency) })}
                  </AppText>
                ) : null}
                <View style={styles.dealCta}>
                  <AppText variant="small" color={colors[0]} style={{ fontWeight: '800' }}>
                    {t('home.dealOrder')}
                  </AppText>
                </View>
              </View>
              <Image
                source={
                  s.cover_url
                    ? { uri: s.cover_url }
                    : FOOD_PHOTOS.plates[i % FOOD_PHOTOS.plates.length]!
                }
                style={styles.dealPhoto}
              />
            </Pressable>
          </PopIn>
        );
      })}
    </ScrollView>
  );
}

function countdown(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(total / 86400);
  const h = Math.floor((total % 86400) / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const two = (n: number) => String(n).padStart(2, '0');
  return d > 0 ? `${d}d ${two(h)}:${two(m)}` : `${two(h)}:${two(m)}:${two(s)}`;
}

/**
 * "Save 20% · Hurry! Limited time offer" with a live countdown, floating above the tab bar for the
 * deal that ends soonest. Shown only for deals with an end time; can be closed.
 */
export function LiveDealBar({
  stores,
  deals,
}: {
  stores: StoreSummary[];
  deals: Map<string, StoreDeal>;
}) {
  const t = useT();
  const [closed, setClosed] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const soonest = useMemo(() => {
    let best: { store: StoreSummary; deal: StoreDeal } | null = null;
    for (const s of stores) {
      const d = deals.get(s.id);
      if (!d?.ends_at || new Date(d.ends_at).getTime() <= Date.now()) continue;
      if (!best || new Date(d.ends_at) < new Date(best.deal.ends_at!)) best = { store: s, deal: d };
    }
    return best;
  }, [stores, deals]);
  useEffect(() => {
    if (!soonest) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [soonest]);
  if (closed || !soonest) return null;
  const left = new Date(soonest.deal.ends_at!).getTime() - now;
  if (left <= 0) return null;
  const percent = Math.round(soonest.deal.percent_bps / 100);
  return (
    <View style={styles.liveBar} testID="live-deal-bar">
      <Pressable
        style={styles.liveMain}
        onPress={() => router.push({ pathname: '/store/[id]', params: { id: soonest.store.id } })}
        accessibilityRole="button"
      >
        <View style={styles.liveIcon}>
          <Ionicons name="alarm" size={22} color={palette.white} />
        </View>
        <View style={{ flex: 1 }}>
          <AppText variant="bodyStrong" color={palette.brandDark} numberOfLines={1}>
            {t('home.liveSave', { percent, store: soonest.store.name })}
          </AppText>
          <AppText variant="small" muted numberOfLines={1}>
            {t('home.liveHurry')}
          </AppText>
        </View>
        <View style={styles.liveTimer}>
          <AppText variant="small" color={palette.white} style={{ fontWeight: '800' }}>
            {countdown(left)}
          </AppText>
        </View>
      </Pressable>
      <Pressable
        onPress={() => setClosed(true)}
        accessibilityRole="button"
        accessibilityLabel={t('home.liveClose')}
        hitSlop={8}
        style={styles.liveClose}
      >
        <Ionicons name="close" size={18} color={theme.colors.textMuted} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  services: { flexDirection: 'row', gap: theme.spacing.sm },
  tile: { flex: 1, alignItems: 'center', gap: 6 },
  tileCard: {
    alignSelf: 'stretch',
    height: 78,
    borderRadius: 20,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: palette.brand,
    shadowOpacity: 0.12,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    elevation: 3,
  },
  tileGlow: {
    position: 'absolute',
    width: 90,
    height: 90,
    borderRadius: 45,
    right: -40,
    top: -40,
    backgroundColor: 'rgba(255,255,255,0.35)',
  },
  tilePhoto: {
    width: 60,
    height: 60,
    borderRadius: 30,
    borderWidth: 2,
    borderColor: palette.white,
  },
  stack: { width: 64, height: 60 },
  stackItem: { position: 'absolute', width: 36, height: 36, resizeMode: 'contain' },
  tileLabel: { fontWeight: '700', fontSize: 12.5, lineHeight: 16 },
  catRow: { paddingHorizontal: theme.spacing.lg, gap: theme.spacing.md },
  cat: { width: 74, alignItems: 'center', gap: theme.spacing.xs },
  catCircle: {
    width: 70,
    height: 70,
    borderRadius: 35,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  catPhoto: { width: 70, height: 70 },
  catLabel: { width: 74 },
  dealRow: { paddingHorizontal: theme.spacing.lg, gap: theme.spacing.md, paddingVertical: 4 },
  deal: {
    width: 280,
    height: 150,
    borderRadius: 20,
    overflow: 'hidden',
    flexDirection: 'row',
    alignItems: 'center',
  },
  dealText: { flex: 1, padding: theme.spacing.md, gap: 2 },
  dealBig: { color: palette.white, fontSize: 28, lineHeight: 32, fontWeight: '900' },
  dealCta: {
    alignSelf: 'flex-start',
    marginTop: theme.spacing.xs,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: 4,
    borderRadius: theme.radii.pill,
    backgroundColor: palette.white,
  },
  dealPhoto: {
    width: 118,
    height: 118,
    borderRadius: 59,
    marginRight: -24,
    borderWidth: 4,
    borderColor: 'rgba(255,255,255,0.85)',
  },
  liveBar: {
    position: 'absolute',
    left: theme.spacing.md,
    right: theme.spacing.md,
    bottom: theme.spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 18,
    backgroundColor: funPalette.tiles[4].bg,
    borderWidth: 1,
    borderColor: funPalette.tiles[3].bg,
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 8,
  },
  liveMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    padding: theme.spacing.sm,
  },
  liveIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: palette.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  liveTimer: {
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: palette.brandDark,
  },
  liveClose: { padding: theme.spacing.sm },
});
