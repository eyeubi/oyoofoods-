import { Pressable, StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import type { StoreSummary } from '@oyoo/api-client';
import { formatMoney } from '@oyoo/domain';
import { funPalette, palette, theme } from '@oyoo/theme';
import { AppText } from './AppText';
import { Badge } from './StatusBadge';
import { useT } from '../i18n/I18nProvider';

/** Restaurant card: cover photo with rating, delivery time and free-delivery tags on top. */
export function StoreCard({
  store,
  currency,
  onPress,
  compact = false,
  dealPercent = null,
}: {
  store: StoreSummary;
  currency: string;
  onPress: () => void;
  /** Smaller photo and one line of text, for carousels. */
  compact?: boolean;
  /** The restaurant's live deal, in whole percent off. */
  dealPercent?: number | null;
}) {
  const t = useT();
  const rated = store.rating_count > 0;
  const freeDelivery = store.delivery_fee === 0;
  const eta = t('store.eta', { from: store.eta_minutes, to: store.eta_minutes + 10 });
  const fee =
    store.delivery_fee !== null && !freeDelivery
      ? t('store.deliveryFee', { fee: formatMoney(store.delivery_fee, currency) })
      : null;
  const distance =
    store.distance_meters !== null
      ? store.distance_meters < 1000
        ? `${Math.round(store.distance_meters)} m`
        : `${(store.distance_meters / 1000).toFixed(1)} km`
      : null;
  const meta = [fee, distance].filter(Boolean) as string[];
  const tone = funPalette.tiles[store.name.length % funPalette.tiles.length]!;

  const label = [
    store.name,
    store.is_open ? null : t('store.closedNow'),
    dealPercent ? t('store.deal', { percent: dealPercent }) : null,
    rated ? `★ ${store.rating_avg.toFixed(1)} (${store.rating_count})` : t('store.new'),
    eta,
    freeDelivery ? t('store.freeDelivery') : fee,
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.card, pressed && { transform: [{ scale: 0.98 }] }]}
    >
      <View>
        {store.cover_url ? (
          <Image
            source={store.cover_url}
            style={[styles.cover, compact && styles.coverCompact]}
            contentFit="cover"
            transition={150}
          />
        ) : (
          <View
            style={[
              styles.cover,
              compact && styles.coverCompact,
              styles.coverPlaceholder,
              { backgroundColor: tone.bg },
            ]}
          >
            {/* Decorative bubbles and the restaurant's initial in a white badge. */}
            <View style={[styles.bubble, styles.bubbleA, { backgroundColor: tone.fg }]} />
            <View style={[styles.bubble, styles.bubbleB, { backgroundColor: tone.fg }]} />
            <Ionicons name="restaurant" size={90} color={tone.fg} style={styles.watermark} />
            <View style={styles.initial}>
              <AppText variant="h1" color={tone.fg}>
                {store.name.charAt(0)}
              </AppText>
            </View>
          </View>
        )}

        <View style={styles.topTags}>
          <View style={styles.leftTags}>
            {dealPercent ? (
              <View style={[styles.pill, styles.dealPill]} testID="store-deal">
                <Ionicons name="pricetag" size={12} color={theme.colors.onPrimary} />
                <AppText variant="small" color={theme.colors.onPrimary}>
                  {t('store.deal', { percent: dealPercent })}
                </AppText>
              </View>
            ) : null}
            {freeDelivery ? (
              <View style={[styles.pill, { backgroundColor: funPalette.fresh }]}>
                <Ionicons name="bicycle" size={12} color={theme.colors.onPrimary} />
                <AppText variant="small" color={theme.colors.onPrimary}>
                  {t('store.freeDelivery')}
                </AppText>
              </View>
            ) : null}
          </View>
          <View style={[styles.pill, styles.ratingPill]}>
            <Ionicons name="star" size={12} color={funPalette.star} />
            <AppText variant="small" color={theme.colors.text}>
              {rated
                ? // Left-to-right isolate keeps "4.2 (6)" in order inside Urdu text.
                  `\u2066${store.rating_avg.toFixed(1)} (${store.rating_count})\u2069`
                : t('store.new')}
            </AppText>
          </View>
        </View>
        <View style={[styles.pill, styles.etaPill]}>
          <Ionicons name="time-outline" size={12} color={theme.colors.onPrimary} />
          <AppText variant="small" color={theme.colors.onPrimary}>
            {eta}
          </AppText>
        </View>

        {store.logo_url && !compact ? (
          <Image source={store.logo_url} style={styles.logo} contentFit="cover" />
        ) : null}
        {!store.is_open ? (
          <View style={styles.closedOverlay}>
            <Badge label={t('store.closedNow')} tone="neutral" />
          </View>
        ) : null}
      </View>
      <View style={styles.body}>
        <AppText variant={compact ? 'bodyStrong' : 'h3'} numberOfLines={1}>
          {store.name}
        </AppText>
        {store.description && !compact ? (
          <AppText variant="caption" muted numberOfLines={1}>
            {store.description}
          </AppText>
        ) : null}
        {meta.length ? (
          <AppText variant="small" muted numberOfLines={1}>
            {meta.join('  ·  ')}
          </AppText>
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: theme.colors.surface,
    borderRadius: 20,
    overflow: 'hidden',
    shadowColor: '#111827',
    shadowOpacity: 0.08,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 3,
  },
  cover: { height: 150, width: '100%' },
  coverCompact: { height: 120 },
  coverPlaceholder: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  bubble: { position: 'absolute', borderRadius: 999, opacity: 0.12 },
  bubbleA: { width: 180, height: 180, top: -60, left: -40 },
  bubbleB: { width: 120, height: 120, bottom: -50, right: 40 },
  watermark: {
    position: 'absolute',
    right: -10,
    top: 10,
    opacity: 0.1,
    transform: [{ rotate: '-15deg' }],
  },
  initial: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: theme.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topTags: {
    position: 'absolute',
    top: theme.spacing.sm,
    left: theme.spacing.sm,
    right: theme.spacing.sm,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: theme.radii.pill,
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: 3,
  },
  leftTags: { alignItems: 'flex-start', gap: theme.spacing.xs },
  dealPill: { backgroundColor: palette.brandDark },
  ratingPill: { backgroundColor: theme.colors.surface },
  etaPill: {
    position: 'absolute',
    left: theme.spacing.sm,
    bottom: theme.spacing.sm,
    backgroundColor: 'rgba(17, 24, 39, 0.72)',
  },
  logo: {
    position: 'absolute',
    right: theme.spacing.md,
    bottom: -18,
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 3,
    borderColor: theme.colors.surface,
    backgroundColor: theme.colors.surface,
  },
  closedOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: theme.colors.overlay,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: { padding: theme.spacing.md, gap: theme.spacing.xxs },
});
