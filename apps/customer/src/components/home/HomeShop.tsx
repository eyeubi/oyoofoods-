import { useEffect, useMemo, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import type { StoreCategory, StoreDeal, StoreSummary } from '@oyoo/api-client';
import { formatMoney } from '@oyoo/domain';
import { funPalette, palette, theme } from '@oyoo/theme';
import { AppText, FOOD_PHOTOS, useT } from '@oyoo/ui';
import { Gradient, PopIn } from './Decor';

const isImage = (icon: string | null) => !!icon && /^https?:\/\//.test(icon);

/** Slug of the grocery category the "Oyoo Mart" tile opens. */
export const MART_CATEGORY = 'grocery';

/**
 * The four big doors at the top of the home screen: all restaurants, Oyoo Mart (shops and
 * groceries), restaurants with offers, and the best rated.
 */
export function ServiceTiles() {
  const t = useT();
  const tiles = [
    {
      key: 'food',
      label: t('home.svc.food'),
      sub: t('home.svc.foodSub'),
      bg: funPalette.tiles[0].bg,
      image: FOOD_PHOTOS.services.food,
      onPress: () => router.push('/search'),
    },
    {
      key: 'mart',
      label: t('home.svc.mart'),
      sub: t('home.svc.martSub'),
      bg: funPalette.tiles[2].bg,
      image: null,
      onPress: () => router.push({ pathname: '/search', params: { category: MART_CATEGORY } }),
    },
    {
      key: 'offers',
      label: t('home.svc.offers'),
      sub: t('home.svc.offersSub'),
      bg: funPalette.tiles[1].bg,
      image: FOOD_PHOTOS.services.offers,
      onPress: () => router.push({ pathname: '/search', params: { deals: '1' } }),
    },
    {
      key: 'top',
      label: t('home.svc.top'),
      sub: t('home.svc.topSub'),
      bg: funPalette.tiles[3].bg,
      image: FOOD_PHOTOS.services.fresh,
      onPress: () => router.push({ pathname: '/search', params: { sort: 'rating' } }),
    },
  ];
  return (
    <View style={styles.services}>
      {tiles.map((tile) => (
        <Pressable
          key={tile.key}
          onPress={tile.onPress}
          accessibilityRole="button"
          accessibilityLabel={`${tile.label}. ${tile.sub}`}
          style={({ pressed }) => [styles.service, pressed && { transform: [{ scale: 0.96 }] }]}
        >
          <View style={[styles.serviceCircle, { backgroundColor: tile.bg }]}>
            {tile.image ? (
              <Image source={tile.image} style={styles.servicePhoto} />
            ) : (
              <View style={styles.martStack}>
                <Image
                  source={FOOD_PHOTOS.mart[1]!}
                  style={[styles.martItem, { left: 2, top: 14 }]}
                />
                <Image
                  source={FOOD_PHOTOS.mart[0]!}
                  style={[styles.martItem, { right: 4, top: 2 }]}
                />
                <Image
                  source={FOOD_PHOTOS.mart[3]!}
                  style={[styles.martItem, { left: 14, bottom: 0 }]}
                />
              </View>
            )}
            {tile.key === 'offers' ? (
              <View style={styles.serviceBadge}>
                <Ionicons name="pricetag" size={12} color={palette.white} />
              </View>
            ) : null}
            {tile.key === 'top' ? (
              <View style={[styles.serviceBadge, { backgroundColor: funPalette.star }]}>
                <Ionicons name="star" size={12} color={palette.white} />
              </View>
            ) : null}
          </View>
          <AppText variant="bodyStrong" style={styles.serviceLabel} numberOfLines={1}>
            {tile.label}
          </AppText>
        </Pressable>
      ))}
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
      {categories.map((c, i) => {
        const photo =
          FOOD_PHOTOS.categories[c.slug] ??
          (isImage(c.icon)
            ? { uri: c.icon! }
            : c.slug === MART_CATEGORY
              ? FOOD_PHOTOS.mart[1]
              : null);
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
                <Image
                  source={photo}
                  style={
                    c.slug === MART_CATEGORY && !FOOD_PHOTOS.categories[c.slug]
                      ? styles.catMart
                      : styles.catPhoto
                  }
                />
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
  services: { flexDirection: 'row', justifyContent: 'space-between', gap: theme.spacing.xs },
  service: { flex: 1, alignItems: 'center', gap: theme.spacing.xs },
  serviceCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  servicePhoto: { width: 60, height: 60, borderRadius: 30 },
  martStack: { width: 64, height: 60 },
  martItem: { position: 'absolute', width: 34, height: 34 },
  serviceBadge: {
    position: 'absolute',
    right: -2,
    top: -2,
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: palette.white,
    backgroundColor: palette.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  serviceLabel: { fontSize: 13 },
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
  catMart: { width: 48, height: 48 },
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
