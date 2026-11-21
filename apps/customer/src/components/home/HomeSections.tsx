import type { ComponentProps } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import type { StoreCategory, StoreDeal, StoreSort, StoreSummary } from '@oyoo/api-client';
import { funPalette, theme } from '@oyoo/theme';
import { AppText, StoreCard, useI18n, useT } from '@oyoo/ui';
import { dealPercent } from '@/state/deals';
import { Gradient, Mountains, PopIn } from './Decor';

type IconName = ComponentProps<typeof Ionicons>['name'];

const isImage = (icon: string | null) => !!icon && /^https?:\/\//.test(icon);

/** Section title with a small coloured icon and an optional subtitle. */
export function SectionTitle({
  icon,
  tone = 0,
  title,
  subtitle,
}: {
  icon: IconName;
  tone?: number;
  title: string;
  subtitle?: string;
}) {
  const c = funPalette.tiles[tone % funPalette.tiles.length]!;
  return (
    <View style={styles.sectionTitle}>
      <View style={[styles.sectionIcon, { backgroundColor: c.bg }]}>
        <Ionicons name={icon} size={18} color={c.fg} />
      </View>
      <View style={{ flex: 1 }}>
        <AppText variant="h3">{title}</AppText>
        {subtitle ? (
          <AppText variant="small" muted>
            {subtitle}
          </AppText>
        ) : null}
      </View>
    </View>
  );
}

/** Coloured shortcuts that open search with a filter already applied. */
export function QuickFilters({ hasLocation }: { hasLocation: boolean }) {
  const t = useT();
  const items: Array<{
    key: string;
    icon: IconName;
    params: { sort?: StoreSort; open?: string };
  }> = [
    { key: 'topRated', icon: 'star', params: { sort: 'rating' } },
    { key: 'fast', icon: 'flash', params: { sort: 'delivery_time' } },
    { key: 'open', icon: 'time', params: { open: '1' } },
    ...(hasLocation
      ? [{ key: 'near', icon: 'navigate' as IconName, params: { sort: 'distance' as StoreSort } }]
      : []),
  ];
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.quickRow}
    >
      {items.map((item, i) => {
        const c = funPalette.tiles[(i * 2) % funPalette.tiles.length]!;
        return (
          <Pressable
            key={item.key}
            onPress={() => router.push({ pathname: '/search', params: item.params })}
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.quick,
              { backgroundColor: c.bg },
              pressed && { opacity: 0.8 },
            ]}
          >
            <Ionicons name={item.icon} size={16} color={c.fg} />
            <AppText
              variant="caption"
              color={c.fg}
              style={{ fontWeight: theme.fontWeights.semibold }}
            >
              {t(`home.quick.${item.key}`)}
            </AppText>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/** Up to seven categories as colourful tiles in a 4-column grid, plus "All". */
export function CategoryGrid({ categories }: { categories: StoreCategory[] }) {
  const t = useT();
  const shown = categories.slice(0, 7);
  const open = (slug?: string) =>
    router.push(slug ? { pathname: '/search', params: { category: slug } } : '/search');
  return (
    <View style={styles.grid}>
      {shown.map((c, i) => {
        const colors = funPalette.tiles[i % funPalette.tiles.length]!;
        return (
          <PopIn key={c.id} delay={i * 40} style={styles.gridCell}>
            <Pressable
              onPress={() => open(c.slug)}
              accessibilityRole="button"
              accessibilityLabel={c.name}
              style={({ pressed }) => [
                styles.tile,
                { backgroundColor: colors.bg },
                pressed && { opacity: 0.75 },
              ]}
            >
              {isImage(c.icon) ? (
                <Image
                  source={c.icon!}
                  style={styles.tileImage}
                  contentFit="contain"
                  transition={150}
                />
              ) : (
                <AppText variant="h2" color={colors.fg}>
                  {c.name.charAt(0)}
                </AppText>
              )}
            </Pressable>
            <AppText variant="small" center numberOfLines={1} style={styles.tileLabel}>
              {c.name}
            </AppText>
          </PopIn>
        );
      })}
      <PopIn delay={shown.length * 40} style={styles.gridCell}>
        <Pressable
          onPress={() => open()}
          accessibilityRole="button"
          accessibilityLabel={t('home.allCategories')}
          style={({ pressed }) => [styles.tile, styles.allTile, pressed && { opacity: 0.75 }]}
        >
          <Ionicons name="grid" size={26} color={theme.colors.onPrimary} />
        </Pressable>
        <AppText variant="small" center numberOfLines={1} style={styles.tileLabel}>
          {t('home.allCategories')}
        </AppText>
      </PopIn>
    </View>
  );
}

/** "Top rated" as a carousel with a big rank number on each card. */
/** A row of compact restaurant cards; ranked rows add a #1, #2… badge. */
export function RankedCarousel({
  stores,
  currency,
  deals,
  ranked = true,
}: {
  stores: StoreSummary[];
  currency: string;
  deals?: Map<string, StoreDeal>;
  ranked?: boolean;
}) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.rankRow}
    >
      {stores.map((s, i) => (
        <View key={s.id} style={styles.rankItem}>
          <StoreCard
            store={s}
            currency={currency}
            compact
            dealPercent={dealPercent(deals?.get(s.id))}
            onPress={() => router.push({ pathname: '/store/[id]', params: { id: s.id } })}
          />
          {ranked ? (
            <View style={styles.rankBadge} pointerEvents="none">
              <Gradient colors={funPalette.gradients[(i + 1) % funPalette.gradients.length]!} />
              <AppText variant="bodyStrong" color={theme.colors.onPrimary}>
                #{i + 1}
              </AppText>
            </View>
          ) : null}
        </View>
      ))}
    </ScrollView>
  );
}

/** A colourful card between restaurants that sends people to a category. */
export function SpotlightCard({ category, index }: { category: StoreCategory; index: number }) {
  const { t, isRTL } = useI18n();
  const colors = funPalette.gradients[(index + 1) % funPalette.gradients.length]!;
  return (
    <PopIn>
      <Pressable
        onPress={() => router.push({ pathname: '/search', params: { category: category.slug } })}
        accessibilityRole="button"
        style={({ pressed }) => [styles.pop, pressed && { opacity: 0.9 }]}
      >
        <Gradient colors={colors} />
        <View style={styles.popBubble} />
        <View style={{ flex: 1, gap: theme.spacing.xs }}>
          <AppText variant="h3" color={theme.colors.onPrimary}>
            {t('home.spotlight.title', { name: category.name })}
          </AppText>
          <AppText variant="caption" color="rgba(255,255,255,0.92)">
            {t('home.spotlight.body', { name: category.name })}
          </AppText>
          <View style={styles.popCta}>
            <AppText
              variant="small"
              color={colors[0]}
              style={{ fontWeight: theme.fontWeights.bold }}
            >
              {t('home.spotlight.cta')}
            </AppText>
            <Ionicons name={isRTL ? 'arrow-back' : 'arrow-forward'} size={14} color={colors[0]} />
          </View>
        </View>
        {isImage(category.icon) ? (
          <Image source={category.icon!} style={styles.popImage} contentFit="contain" />
        ) : null}
      </Pressable>
    </PopIn>
  );
}

/** A small feature tip between restaurants (scheduling, rider chat). */
export function TipCard({ kind, index }: { kind: 'schedule' | 'chat'; index: number }) {
  const t = useT();
  const c = funPalette.tiles[(index + 3) % funPalette.tiles.length]!;
  return (
    <PopIn>
      <View style={[styles.tip, { backgroundColor: c.bg }]}>
        <View style={[styles.tipIcon, { borderColor: c.fg }]}>
          <Ionicons
            name={kind === 'schedule' ? 'calendar' : 'chatbubbles'}
            size={22}
            color={c.fg}
          />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <AppText variant="bodyStrong" color={c.fg}>
            {t(`home.tip.${kind}.title`)}
          </AppText>
          <AppText variant="caption" color={c.fg}>
            {t(`home.tip.${kind}.body`)}
          </AppText>
        </View>
      </View>
    </PopIn>
  );
}

/** End of the list: mountains and a note that more restaurants are coming. */
export function HomeFooter() {
  const t = useT();
  return (
    <View style={styles.footer}>
      <Mountains height={90} color={theme.colors.primary} opacity={0.12} />
      <Ionicons name="restaurant" size={28} color={theme.colors.primary} />
      <AppText variant="bodyStrong" center>
        {t('home.end.title')}
      </AppText>
      <AppText variant="caption" muted center style={{ maxWidth: 280 }}>
        {t('home.end.body')}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  sectionTitle: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
  sectionIcon: {
    width: 34,
    height: 34,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickRow: { gap: theme.spacing.sm, paddingHorizontal: theme.spacing.lg },
  quick: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.xs,
    paddingHorizontal: theme.spacing.md,
    minHeight: 38,
    borderRadius: theme.radii.pill,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: theme.spacing.md,
  },
  gridCell: { width: '23%', alignItems: 'center', gap: theme.spacing.xs },
  tile: {
    width: '100%',
    aspectRatio: 1,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  allTile: { backgroundColor: theme.colors.primary },
  tileImage: { width: '62%', height: '62%' },
  tileLabel: { fontWeight: theme.fontWeights.semibold },
  rankRow: { gap: theme.spacing.md, paddingHorizontal: theme.spacing.lg, paddingTop: 10 },
  rankItem: { width: 240 },
  // Bottom-right of the photo, clear of the deal and rating tags at the top.
  rankBadge: {
    position: 'absolute',
    top: 82,
    right: 8,
    minWidth: 44,
    height: 32,
    paddingHorizontal: theme.spacing.sm,
    borderRadius: 12,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    transform: [{ rotate: '-6deg' }],
  },
  pop: {
    minHeight: 132,
    borderRadius: 24,
    overflow: 'hidden',
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
    padding: theme.spacing.lg,
  },
  popBubble: {
    position: 'absolute',
    right: -30,
    top: -30,
    width: 150,
    height: 150,
    borderRadius: 75,
    backgroundColor: 'rgba(255,255,255,0.16)',
  },
  popCta: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: theme.spacing.xs,
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radii.pill,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: 6,
  },
  popImage: { width: 96, height: 96 },
  tip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
    padding: theme.spacing.lg,
    borderRadius: 20,
  },
  tipIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 2,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
  },
  footer: {
    alignItems: 'center',
    gap: theme.spacing.xs,
    paddingTop: theme.spacing.xl,
    paddingBottom: 110,
    marginTop: theme.spacing.md,
    overflow: 'hidden',
  },
});
