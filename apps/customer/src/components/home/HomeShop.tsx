import { useEffect, useMemo, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import type { StoreCategory, StoreDeal, StoreSummary } from '@oyoo/api-client';
import { formatMoney } from '@oyoo/domain';
import { funPalette, palette, theme } from '@oyoo/theme';
import { AppText, FOOD_PHOTOS, useT } from '@oyoo/ui';
import { Gradient, PopIn } from './Decor';
import { ServiceIcon, type ServiceKind } from './ServiceIcons';

const isImage = (icon: string | null) => !!icon && /^https?:\/\//.test(icon);

/** Category slugs of the main products on the home screen (opened by the four big tiles). */
export const MART_CATEGORY = 'oyoo-mart';
export const GROCERY_CATEGORY = 'grocery';
export const HEALTH_CATEGORY = 'health-beauty';
export const HOME_CHEF_CATEGORY = 'home-chef';
/** Shops rather than restaurants: kept out of the food mood row and the restaurant lists. */
export const SHOP_CATEGORIES = new Set([MART_CATEGORY, GROCERY_CATEGORY, HEALTH_CATEGORY]);

/** The category each main product lists (Food lists every restaurant, so none). */
export const SERVICE_CATEGORY: Record<ServiceKind, string | null> = {
  food: null,
  mart: MART_CATEGORY,
  grocery: GROCERY_CATEGORY,
  health: HEALTH_CATEGORY,
};

const TILE_TINT: Record<ServiceKind, string> = {
  food: '#FFF1E6',
  mart: '#FFE6D5',
  grocery: '#EAF7E6',
  health: '#FDEBF1',
};

/**
 * The four main products of the app, side by side: Food, Oyoo Mart, Grocery and Health & Beauty.
 * The one being shown is highlighted (Food on the home screen). A tap opens that product's shops
 * in a grid, or calls onSelect when the screen handles it itself.
 */
export function ServiceTiles({
  selected,
  onSelect,
}: {
  selected?: ServiceKind;
  onSelect?: (kind: ServiceKind) => void;
}) {
  const t = useT();
  const tiles: Array<{ key: ServiceKind; label: string; sub: string }> = [
    { key: 'food', label: t('home.svc.food'), sub: t('home.svc.foodSub') },
    { key: 'mart', label: t('home.svc.mart'), sub: t('home.svc.martSub') },
    { key: 'grocery', label: t('home.svc.grocery'), sub: t('home.svc.grocerySub') },
    { key: 'health', label: t('home.svc.health'), sub: t('home.svc.healthSub') },
  ];
  const open = (kind: ServiceKind) =>
    onSelect ? onSelect(kind) : router.push({ pathname: '/browse/[kind]', params: { kind } });
  return (
    <View style={styles.services}>
      {tiles.map((tile, i) => {
        const on = tile.key === selected;
        return (
          <PopIn key={tile.key} delay={80 + i * 70} style={{ flex: 1 }}>
            <Pressable
              onPress={() => open(tile.key)}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${tile.label}. ${tile.sub}`}
              testID={`service-${tile.key}`}
              style={({ pressed }) => [styles.tile, pressed && { transform: [{ scale: 0.95 }] }]}
            >
              <View
                style={[
                  styles.tileCard,
                  { backgroundColor: on ? palette.white : TILE_TINT[tile.key] },
                  on && styles.tileCardOn,
                ]}
              >
                <View style={styles.tileGlow} />
                <ServiceIcon kind={tile.key} size={50} />
              </View>
              <AppText
                variant="small"
                center
                numberOfLines={2}
                style={[styles.tileLabel, on && styles.tileLabelOn]}
                color={on ? theme.colors.primaryPressed : theme.colors.text}
              >
                {tile.label}
              </AppText>
              <View style={[styles.tileDot, on && styles.tileDotOn]} />
            </Pressable>
          </PopIn>
        );
      })}
    </View>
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
    height: 76,
    borderRadius: 22,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: 'transparent',
  },
  tileCardOn: {
    borderColor: palette.brand,
    shadowColor: palette.brand,
    shadowOpacity: 0.28,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 5 },
    elevation: 6,
  },
  tileGlow: {
    position: 'absolute',
    width: 70,
    height: 70,
    borderRadius: 35,
    right: -26,
    top: -30,
    backgroundColor: 'rgba(255,255,255,0.55)',
  },
  tileLabel: { fontWeight: '600', fontSize: 12.5, lineHeight: 16 },
  tileLabelOn: { fontWeight: '800' },
  tileDot: { width: 18, height: 4, borderRadius: 2, backgroundColor: 'transparent', marginTop: -2 },
  tileDotOn: { backgroundColor: palette.brand },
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
