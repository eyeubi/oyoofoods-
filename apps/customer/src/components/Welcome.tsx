import { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Image,
  Pressable,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BRAND_NAME, palette, theme } from '@oyoo/theme';
import { AppText, FOOD_PHOTOS, LogoMark, useT } from '@oyoo/ui';
import { useAppState } from '@/state/app';

// Titles and texts are the welcome.<n>.title / welcome.<n>.body translation keys.
const SLIDES = [1, 2, 3];

/** A slowly turning plate of food, partly off the edge of the screen. */
function Plate({
  photo,
  size,
  style,
  reverse = false,
}: {
  photo: number;
  size: number;
  style: object;
  reverse?: boolean;
}) {
  const spin = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(spin, {
        toValue: 1,
        duration: 60_000,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [spin]);
  const rotate = spin.interpolate({
    inputRange: [0, 1],
    outputRange: reverse ? ['360deg', '0deg'] : ['0deg', '360deg'],
  });
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.plate,
        { width: size, height: size, borderRadius: size / 2, transform: [{ rotate }] },
        style,
      ]}
    >
      <Image
        source={FOOD_PHOTOS.plates[photo]!}
        style={{ width: size, height: size, borderRadius: size / 2 }}
      />
    </Animated.View>
  );
}

/** First-launch splash and onboarding. Rendered by the root layout before the navigator. */
export function Welcome() {
  const { completeOnboarding } = useAppState();
  const t = useT();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [index, setIndex] = useState(0);
  const slide = SLIDES[index]!;
  const last = index === SLIDES.length - 1;
  const big = Math.min(width * 0.62, 300);
  const small = big * 0.68;

  return (
    <View style={styles.fill}>
      {/* Faint rings in the background, then plates of food at the corners. */}
      <View
        style={[styles.ring, { width: big * 2.4, height: big * 2.4, borderRadius: big * 1.2 }]}
      />
      <Plate photo={1} size={big} style={{ top: -big * 0.28, right: -big * 0.32 }} />
      <Plate photo={3} size={small} style={{ top: big * 0.62, left: -small * 0.5 }} reverse />
      <Plate photo={4} size={small} style={{ top: big * 1.5, right: -small * 0.5 }} reverse />
      <Plate photo={0} size={big} style={{ bottom: -big * 0.45, left: -big * 0.3 }} />

      <View style={[styles.center, { paddingTop: insets.top }]}>
        <View style={styles.markRing}>
          <LogoMark size={96} />
        </View>
        <AppText style={styles.brand} accessibilityRole="header">
          {BRAND_NAME}
        </AppText>
        <AppText color={palette.white} style={styles.tagline}>
          {t('welcome.tagline')}
        </AppText>
      </View>

      <View style={[styles.bottom, { paddingBottom: insets.bottom + theme.spacing.lg }]}>
        <View style={styles.caption} accessibilityLiveRegion="polite">
          <AppText variant="h3" center color={palette.white}>
            {t(`welcome.${slide}.title`)}
          </AppText>
          <AppText center color="rgba(255,255,255,0.9)">
            {t(`welcome.${slide}.body`)}
          </AppText>
        </View>
        <View
          style={styles.dots}
          accessibilityLabel={t('welcome.step', { n: index + 1, total: SLIDES.length })}
        >
          {SLIDES.map((s, i) => (
            <View key={s} style={[styles.dot, i === index && styles.dotActive]} />
          ))}
        </View>
        <Pressable
          onPress={() => (last ? completeOnboarding() : setIndex(index + 1))}
          accessibilityRole="button"
          style={({ pressed }) => [styles.cta, pressed && { opacity: 0.9 }]}
        >
          <AppText variant="bodyStrong" color={palette.brand}>
            {last ? t('welcome.start') : t('welcome.next')}
          </AppText>
        </Pressable>
        {!last ? (
          <Pressable onPress={completeOnboarding} accessibilityRole="button" style={styles.skip}>
            <AppText color={palette.white}>{t('welcome.skip')}</AppText>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: palette.brand, overflow: 'hidden' },
  ring: {
    position: 'absolute',
    alignSelf: 'center',
    top: '18%',
    borderWidth: 40,
    borderColor: 'rgba(255,255,255,0.07)',
  },
  plate: {
    position: 'absolute',
    borderWidth: 6,
    borderColor: 'rgba(255,255,255,0.85)',
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.sm,
    zIndex: 1,
  },
  markRing: { padding: 8, borderRadius: 34, backgroundColor: 'rgba(255,255,255,0.22)' },
  brand: {
    color: palette.white,
    fontSize: 44,
    lineHeight: 54,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  tagline: { fontSize: 16, opacity: 0.95 },
  bottom: { paddingHorizontal: theme.spacing.xl, gap: theme.spacing.md, zIndex: 1 },
  caption: {
    gap: theme.spacing.xs,
    padding: theme.spacing.md,
    borderRadius: 20,
    backgroundColor: 'rgba(0,0,0,0.18)',
  },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: theme.spacing.sm },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.45)' },
  dotActive: { width: 24, backgroundColor: palette.white },
  cta: {
    minHeight: 54,
    borderRadius: theme.radii.pill,
    backgroundColor: palette.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  skip: { minHeight: theme.minTouchTarget, alignItems: 'center', justifyContent: 'center' },
});
