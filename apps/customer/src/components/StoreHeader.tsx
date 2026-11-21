import { Image as RNImage, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import type { StoreDeal, StoreDetail } from '@oyoo/api-client';
import { formatMoney } from '@oyoo/domain';
import { funPalette, palette, theme } from '@oyoo/theme';
import { AppText, FOOD_PHOTOS, useT } from '@oyoo/ui';
import { DealBanner } from '@/components/DealBanner';
import { Gradient } from '@/components/home/Decor';

/** A small rounded fact on the restaurant header: rating, prep time, minimum order, open or closed. */
function Fact({
  icon,
  label,
  tone = 'plain',
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  tone?: 'plain' | 'good' | 'bad' | 'star';
}) {
  const colors = {
    plain: { bg: theme.colors.background, fg: theme.colors.text },
    good: { bg: theme.colors.successSoft, fg: theme.colors.success },
    bad: { bg: theme.colors.errorSoft, fg: theme.colors.error },
    star: { bg: '#FFF7E0', fg: '#92400E' },
  }[tone];
  return (
    <View style={[styles.fact, { backgroundColor: colors.bg }]}>
      <Ionicons name={icon} size={14} color={tone === 'star' ? funPalette.star : colors.fg} />
      <AppText variant="small" color={colors.fg} style={{ fontWeight: '600' }}>
        {label}
      </AppText>
    </View>
  );
}

/**
 * Top of a restaurant's menu: the cover photo (or a plate of food) under a fade, the logo, name and
 * description on a card that rises over it, quick facts, the restaurant's deal and section tabs.
 */
export function StoreHeader({
  store,
  currency,
  deal,
  sections,
  active,
  onJump,
}: {
  store: StoreDetail;
  currency: string;
  deal: StoreDeal | undefined;
  sections: string[];
  /** The section tab shown as selected. */
  active: number;
  onJump: (index: number) => void;
}) {
  const t = useT();
  const fallback = FOOD_PHOTOS.plates[store.name.length % FOOD_PHOTOS.plates.length]!;
  return (
    <View style={styles.wrap}>
      <View style={styles.hero}>
        {store.cover_url ? (
          <Image
            source={store.cover_url}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            transition={150}
          />
        ) : (
          <>
            <Gradient colors={funPalette.gradients[0]} />
            <RNImage source={fallback} style={styles.heroPlate} />
          </>
        )}
        <View style={styles.heroFade} />
      </View>

      <View style={styles.card}>
        <View style={styles.titleRow}>
          <View style={styles.logo}>
            {store.logo_url ? (
              <Image source={store.logo_url} style={styles.logoImage} contentFit="cover" />
            ) : (
              <AppText variant="h2" color={palette.brand}>
                {store.name.charAt(0)}
              </AppText>
            )}
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <AppText variant="h1" numberOfLines={2}>
              {store.name}
            </AppText>
            <AppText variant="small" muted numberOfLines={1}>
              {store.address_line}, {store.city}
            </AppText>
          </View>
        </View>
        {store.description ? <AppText muted>{store.description}</AppText> : null}

        <View style={styles.facts}>
          {store.is_open ? (
            <Fact icon="ellipse" label={t('storePage.openNow')} tone="good" />
          ) : (
            <Fact icon="moon" label={t('storePage.closedNow')} tone="bad" />
          )}
          {store.rating_count > 0 ? (
            <Fact
              icon="star"
              tone="star"
              label={`⁦${store.rating_avg.toFixed(1)} (${store.rating_count})⁩`}
            />
          ) : null}
          <Fact
            icon="time-outline"
            label={t('storePage.prep', { minutes: store.prep_time_minutes })}
          />
          {store.min_order_amount > 0 ? (
            <Fact
              icon="bag-handle-outline"
              label={t('storePage.minShort', {
                amount: formatMoney(store.min_order_amount, currency),
              })}
            />
          ) : null}
        </View>

        {deal ? <DealBanner deal={deal} currency={currency} /> : null}
      </View>

      {sections.length > 1 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.tabs}
          accessibilityRole="tablist"
        >
          {sections.map((name, i) => (
            <Pressable
              key={`${name}-${i}`}
              onPress={() => onJump(i)}
              accessibilityRole="tab"
              accessibilityState={{ selected: i === active }}
              style={({ pressed }) => [
                styles.tab,
                i === active && styles.tabActive,
                pressed && { opacity: 0.8 },
              ]}
            >
              <AppText
                variant="bodyStrong"
                color={i === active ? palette.white : theme.colors.text}
              >
                {name}
              </AppText>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    marginHorizontal: -theme.spacing.lg,
    marginTop: -theme.spacing.lg,
    gap: theme.spacing.md,
  },
  hero: { height: 200, overflow: 'hidden', backgroundColor: palette.brand },
  heroPlate: {
    position: 'absolute',
    width: 230,
    height: 230,
    borderRadius: 115,
    right: -40,
    top: -20,
    borderWidth: 6,
    borderColor: 'rgba(255,255,255,0.85)',
  },
  heroFade: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 70,
    backgroundColor: 'rgba(0,0,0,0.12)',
  },
  card: {
    marginTop: -48,
    marginHorizontal: theme.spacing.lg,
    padding: theme.spacing.lg,
    gap: theme.spacing.sm,
    borderRadius: 24,
    backgroundColor: theme.colors.surface,
    shadowColor: '#111827',
    shadowOpacity: 0.1,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 4,
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md },
  logo: {
    width: 64,
    height: 64,
    borderRadius: 32,
    marginTop: -44,
    borderWidth: 4,
    borderColor: theme.colors.surface,
    backgroundColor: theme.colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  logoImage: { width: 64, height: 64 },
  facts: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.xs },
  fact: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: 5,
    borderRadius: theme.radii.pill,
  },
  tabs: { paddingHorizontal: theme.spacing.lg, gap: theme.spacing.sm },
  tab: {
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.sm,
    borderRadius: theme.radii.pill,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  tabActive: { backgroundColor: palette.brand, borderColor: palette.brand },
});
