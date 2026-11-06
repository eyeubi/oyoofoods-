import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { funPalette, theme } from '@oyoo/theme';
import { AppText, NotificationBell, useT } from '@oyoo/ui';
import { Gradient, Mountains } from './Decor';

type DayPart = 'morning' | 'afternoon' | 'evening' | 'night';

function dayPart(hour: number): DayPart {
  if (hour >= 5 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 17) return 'afternoon';
  if (hour >= 17 && hour < 23) return 'evening';
  return 'night';
}

/**
 * Coloured header of the home screen: delivery location, notifications, a greeting for the time of
 * day and the search bar, over the brand gradient with the Gilgit mountains.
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
  const part = dayPart(new Date().getHours());
  const greeting = t(`home.greet.${part}`);

  return (
    <View style={[styles.hero, { paddingTop: insets.top + theme.spacing.md }]}>
      <Gradient colors={funPalette.gradients[0]} />
      <Mountains height={84} />

      <View style={styles.topRow}>
        <Pressable
          onPress={onLocationPress}
          accessibilityRole="button"
          accessibilityLabel={t('home.deliveringTo', { place: locationLabel })}
          style={({ pressed }) => [styles.location, pressed && { opacity: 0.8 }]}
        >
          <View style={styles.pin}>
            <Ionicons name="location" size={16} color={theme.colors.primary} />
          </View>
          <View style={{ flexShrink: 1 }}>
            <AppText variant="small" color="rgba(255,255,255,0.85)">
              {t('home.deliverTo')}
            </AppText>
            <AppText variant="bodyStrong" color={theme.colors.onPrimary} numberOfLines={1}>
              {locationLabel}
            </AppText>
          </View>
          <Ionicons name="chevron-down" size={16} color={theme.colors.onPrimary} />
        </Pressable>
        {signedIn ? (
          <View style={styles.bell}>
            <NotificationBell
              app="customer"
              color={theme.colors.onPrimary}
              onPress={() => router.push('/notifications')}
            />
          </View>
        ) : null}
      </View>

      <View style={styles.greeting}>
        <AppText variant="h1" color={theme.colors.onPrimary}>
          {firstName ? t('home.greetName', { greeting, name: firstName }) : greeting}
        </AppText>
        <AppText color="rgba(255,255,255,0.92)">{t(`home.hero.${part}`)}</AppText>
      </View>

      <Pressable
        onPress={() => router.push('/search')}
        accessibilityRole="search"
        accessibilityLabel={t('home.searchLabel')}
        style={({ pressed }) => [styles.search, pressed && { opacity: 0.9 }]}
      >
        <Ionicons name="search" size={20} color={theme.colors.primary} />
        <AppText muted style={{ flex: 1 }}>
          {t('home.searchPlaceholder')}
        </AppText>
        <View style={styles.searchGo}>
          <Ionicons name="options-outline" size={16} color={theme.colors.onPrimary} />
        </View>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: {
    paddingHorizontal: theme.spacing.lg,
    paddingBottom: theme.spacing.xl,
    gap: theme.spacing.lg,
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
    overflow: 'hidden',
    backgroundColor: theme.colors.primary,
  },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
  location: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    minHeight: theme.minTouchTarget,
  },
  pin: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: theme.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bell: {
    borderRadius: theme.radii.pill,
    backgroundColor: 'rgba(255,255,255,0.18)',
  },
  greeting: { gap: theme.spacing.xxs },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    minHeight: 52,
    paddingLeft: theme.spacing.md,
    paddingRight: theme.spacing.xs,
    borderRadius: theme.radii.pill,
    backgroundColor: theme.colors.surface,
    shadowColor: '#7F1D1D',
    shadowOpacity: 0.25,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  searchGo: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: theme.colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
