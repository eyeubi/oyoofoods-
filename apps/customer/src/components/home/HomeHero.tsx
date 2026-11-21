import { Image, Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { palette, theme } from '@oyoo/theme';
import { AppText, FOOD_PHOTOS, NotificationBell, useT } from '@oyoo/ui';
import { useCart } from '@/state/cart';

type DayPart = 'morning' | 'afternoon' | 'evening' | 'night';

function dayPart(hour: number): DayPart {
  if (hour >= 5 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 17) return 'afternoon';
  if (hour >= 17 && hour < 23) return 'evening';
  return 'night';
}

/** A round white icon button in the header, with an optional count badge. */
function HeaderIcon({
  icon,
  label,
  onPress,
  count = 0,
}: {
  icon: 'heart-outline' | 'bag-handle-outline';
  label: string;
  onPress: () => void;
  count?: number;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      style={({ pressed }) => [styles.iconButton, pressed && { opacity: 0.7 }]}
    >
      <Ionicons name={icon} size={22} color={palette.white} />
      {count > 0 ? (
        <View style={styles.badge}>
          <AppText variant="small" color={palette.brand} style={styles.badgeText}>
            {count > 9 ? '9+' : count}
          </AppText>
        </View>
      ) : null}
    </Pressable>
  );
}

/**
 * Brand-orange header of the home screen: delivery location, favourites, cart and notifications,
 * a slim search bar, and a greeting for the time of day next to a plate of food.
 */
export function HomeHero({
  locationLabel,
  onLocationPress,
  firstName,
  signedIn,
}: {
  locationLabel: string;
  onLocationPress: () => void;
  firstName: string | null;
  signedIn: boolean;
}) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const { itemCount } = useCart();
  const part = dayPart(new Date().getHours());
  const greeting = t(`home.greet.${part}`);

  return (
    <View style={[styles.hero, { paddingTop: insets.top + theme.spacing.sm }]}>
      {/* Soft circles for depth. */}
      <View style={[styles.blob, { width: 260, height: 260, top: -120, right: -90 }]} />
      <View style={[styles.blob, { width: 160, height: 160, bottom: -40, left: -60 }]} />

      <View style={styles.topRow}>
        <Pressable
          onPress={onLocationPress}
          accessibilityRole="button"
          accessibilityLabel={t('home.deliveringTo', { place: locationLabel })}
          style={({ pressed }) => [styles.location, pressed && { opacity: 0.8 }]}
        >
          <Ionicons name="location-outline" size={22} color={palette.white} />
          <View style={{ flexShrink: 1 }}>
            <AppText variant="small" color="rgba(255,255,255,0.85)">
              {t('home.deliverTo')}
            </AppText>
            <View style={styles.placeRow}>
              <AppText
                variant="bodyStrong"
                color={palette.white}
                numberOfLines={1}
                style={{ flexShrink: 1 }}
              >
                {locationLabel}
              </AppText>
              <Ionicons name="chevron-down" size={14} color={palette.white} />
            </View>
          </View>
        </Pressable>
        <HeaderIcon
          icon="heart-outline"
          label={t('home.favourites')}
          onPress={() => router.push({ pathname: '/search', params: { favourites: '1' } })}
        />
        <HeaderIcon
          icon="bag-handle-outline"
          label={t('home.cart', { count: itemCount })}
          count={itemCount}
          onPress={() => router.push('/cart')}
        />
        {signedIn ? (
          <NotificationBell
            app="customer"
            color={palette.white}
            onPress={() => router.push('/notifications')}
          />
        ) : null}
      </View>

      <Pressable
        onPress={() => router.push('/search')}
        accessibilityRole="search"
        accessibilityLabel={t('home.searchLabel')}
        style={({ pressed }) => [styles.search, pressed && { opacity: 0.92 }]}
      >
        <Ionicons name="search-outline" size={18} color={theme.colors.textMuted} />
        <AppText muted style={styles.searchText} numberOfLines={1}>
          {t('home.searchPlaceholder')}
        </AppText>
      </Pressable>

      <View style={styles.promo}>
        <View style={{ flex: 1, gap: theme.spacing.xs }}>
          <AppText style={styles.greeting} numberOfLines={2}>
            {firstName ? t('home.greetName', { greeting, name: firstName }) : greeting}
          </AppText>
          <AppText color="rgba(255,255,255,0.95)">{t(`home.hero.${part}`)}</AppText>
        </View>
        <View style={styles.plateWrap}>
          <Image source={FOOD_PHOTOS.plates[4]!} style={styles.plate} />
          <Ionicons name="sparkles" size={22} color="#FFE08A" style={styles.sparkle} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: {
    paddingHorizontal: theme.spacing.lg,
    paddingBottom: 44,
    gap: theme.spacing.md,
    overflow: 'hidden',
    backgroundColor: palette.brand,
  },
  blob: { position: 'absolute', borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.08)' },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.xs },
  location: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.xs,
    minHeight: theme.minTouchTarget,
  },
  placeRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  iconButton: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    position: 'absolute',
    top: 2,
    right: 0,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    backgroundColor: palette.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { fontWeight: '800', fontSize: 11, lineHeight: 14 },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    height: 42,
    paddingHorizontal: theme.spacing.md,
    borderRadius: 21,
    backgroundColor: palette.white,
  },
  searchText: { flex: 1, fontSize: 15 },
  promo: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md },
  greeting: { color: palette.white, fontSize: 24, lineHeight: 30, fontWeight: '800' },
  plateWrap: { width: 112, height: 112 },
  plate: {
    width: 112,
    height: 112,
    borderRadius: 56,
    borderWidth: 4,
    borderColor: 'rgba(255,255,255,0.9)',
    transform: [{ rotate: '-8deg' }],
  },
  sparkle: { position: 'absolute', top: -4, left: -6 },
});
