import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { palette, theme } from '@oyoo/theme';
import { AppText, NotificationBell, useT } from '@oyoo/ui';
import { useCart } from '@/state/cart';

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
 * Brand-orange header of the home screen: delivery location, favourites, cart and notifications
 * in a slim bar, the edge-to-edge sponsored slider (`slider`) under it, and the search bar floating
 * on the slider's bottom edge.
 */
export function HomeHero({
  locationLabel,
  onLocationPress,
  signedIn,
  slider,
}: {
  locationLabel: string;
  onLocationPress: () => void;
  signedIn: boolean;
  slider?: ReactNode;
}) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const { itemCount } = useCart();

  return (
    <View>
      <View style={[styles.hero, { paddingTop: insets.top + theme.spacing.xs }]}>
        {/* Soft circles for depth. */}
        <View style={[styles.blob, { width: 220, height: 220, top: -120, right: -80 }]} />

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
      </View>

      {/* The sponsored slider runs edge to edge under the orange bar. */}
      {slider}

      {/* The search bar floats on the bottom edge of the slider. */}
      <Pressable
        onPress={() => router.push('/search')}
        accessibilityRole="search"
        accessibilityLabel={t('home.searchLabel')}
        style={({ pressed }) => [styles.search, pressed && { opacity: 0.92 }]}
      >
        <Ionicons name="search" size={18} color={palette.brand} />
        <AppText muted style={styles.searchText} numberOfLines={1}>
          {t('home.searchPlaceholder')}
        </AppText>
        <View style={styles.searchGo}>
          <Ionicons name="arrow-forward" size={16} color={palette.white} />
        </View>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: {
    paddingHorizontal: theme.spacing.lg,
    paddingBottom: theme.spacing.xs,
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
    height: 46,
    marginTop: -23,
    marginHorizontal: theme.spacing.lg,
    paddingLeft: theme.spacing.md,
    paddingRight: 5,
    borderRadius: 23,
    backgroundColor: palette.white,
    shadowColor: '#000',
    shadowOpacity: 0.16,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  searchText: { flex: 1, fontSize: 14 },
  searchGo: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: palette.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
