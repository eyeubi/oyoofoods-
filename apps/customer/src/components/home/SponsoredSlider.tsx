import { useEffect, useId, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Animated, Image, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import type { HomeBanner, StoreDeal, StoreSummary } from '@oyoo/api-client';
import { funPalette, palette, theme } from '@oyoo/theme';
import { AppText, FOOD_PHOTOS, useT } from '@oyoo/ui';
import { useOpenBanner } from '@/components/HomeBanners';
import { Gradient } from './Decor';

const AUTOPLAY_MS = 4500;
export const SLIDER_HEIGHT = 230;

type Slide =
  | { kind: 'banner'; key: string; banner: HomeBanner }
  | { kind: 'store'; key: string; store: StoreSummary; percent: number | null };

/** Dark fade at the bottom of a photo so white text on it stays readable. */
function Scrim() {
  const id = `s${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Svg width="100%" height="100%" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor="#000" stopOpacity={0.35} />
            <Stop offset="0.35" stopColor="#000" stopOpacity={0} />
            <Stop offset="0.55" stopColor="#000" stopOpacity={0.05} />
            <Stop offset="1" stopColor="#000" stopOpacity={0.78} />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${id})`} />
      </Svg>
    </View>
  );
}

/**
 * Edge-to-edge slider at the top of the home screen for sponsored restaurants: banners set by the
 * Oyoo team first, then restaurants with a live deal. Moves on by itself and follows a swipe.
 */
export function SponsoredSlider({
  banners,
  stores,
  deals,
}: {
  banners: HomeBanner[];
  stores: StoreSummary[];
  deals: Map<string, StoreDeal>;
}) {
  const t = useT();
  const openBanner = useOpenBanner();
  const [width, setWidth] = useState(0);
  const scrollX = useRef(new Animated.Value(0)).current;
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const index = useRef(0);
  const touching = useRef(false);

  const slides = useMemo<Slide[]>(
    () => [
      ...banners.map((b): Slide => ({ kind: 'banner', key: `b-${b.id}`, banner: b })),
      ...stores.slice(0, 6).map((s): Slide => ({
        kind: 'store',
        key: `s-${s.id}`,
        store: s,
        percent: deals.get(s.id) ? Math.round(deals.get(s.id)!.percent_bps / 100) : null,
      })),
    ],
    [banners, stores, deals],
  );

  useEffect(() => {
    if (slides.length < 2 || !width) return;
    const timer = setInterval(() => {
      if (touching.current) return;
      index.current = (index.current + 1) % slides.length;
      scroll.current?.scrollTo({ x: index.current * width, animated: true });
    }, AUTOPLAY_MS);
    return () => clearInterval(timer);
  }, [slides.length, width]);

  if (!slides.length) return null;
  const range = (i: number) => [(i - 1) * width, i * width, (i + 1) * width];

  return (
    <View
      style={styles.wrap}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      accessibilityLabel={t('carousel.label')}
    >
      <Animated.ScrollView
        ref={scroll}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        scrollEventThrottle={16}
        onTouchStart={() => (touching.current = true)}
        onTouchEnd={() => (touching.current = false)}
        onScrollBeginDrag={() => (touching.current = true)}
        onMomentumScrollEnd={(e) => {
          touching.current = false;
          if (width) index.current = Math.round(e.nativeEvent.contentOffset.x / width);
        }}
        // JS driver: the page dots animate their width, which the native driver cannot do.
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { x: scrollX } } }], {
          useNativeDriver: false,
        })}
      >
        {slides.map((slide, i) => {
          // The photo drifts slower than the slide and zooms out a little as it settles.
          const drift = width
            ? scrollX.interpolate({
                inputRange: range(i),
                outputRange: [-90, 0, 90],
                extrapolate: 'clamp',
              })
            : 0;
          const zoom = width
            ? scrollX.interpolate({
                inputRange: range(i),
                outputRange: [1.15, 1.05, 1.15],
                extrapolate: 'clamp',
              })
            : 1.05;
          const textIn = width
            ? scrollX.interpolate({
                inputRange: range(i),
                outputRange: [0, 1, 0],
                extrapolate: 'clamp',
              })
            : 1;
          const b = slide.kind === 'banner' ? slide.banner : null;
          const s = slide.kind === 'store' ? slide.store : null;
          const photo = b?.image_url
            ? { uri: b.image_url }
            : s?.cover_url
              ? { uri: s.cover_url }
              : b
                ? null
                : FOOD_PHOTOS.plates[i % FOOD_PHOTOS.plates.length]!;
          const title = b ? b.title : s!.name;
          const subtitle = b
            ? b.subtitle
            : slide.kind === 'store' && slide.percent
              ? t('carousel.off', { percent: slide.percent })
              : s!.description;
          const onPress = () =>
            b ? openBanner(b) : router.push({ pathname: '/store/[id]', params: { id: s!.id } });
          return (
            <Pressable
              key={slide.key}
              onPress={onPress}
              disabled={b?.action === 'none'}
              accessibilityRole="button"
              accessibilityLabel={[t('sponsored.tag'), title, subtitle].filter(Boolean).join('. ')}
              style={[styles.slide, { width: width || 1 }]}
            >
              {photo ? (
                <Animated.Image
                  source={photo}
                  resizeMode="cover"
                  style={[
                    StyleSheet.absoluteFill,
                    { transform: [{ translateX: drift }, { scale: zoom }] },
                  ]}
                />
              ) : (
                <Gradient colors={funPalette.gradients[i % funPalette.gradients.length]!} />
              )}
              <Scrim />

              <View style={styles.sponsored}>
                <Ionicons name="megaphone" size={11} color={palette.white} />
                <AppText variant="small" color={palette.white} style={styles.sponsoredText}>
                  {t('sponsored.tag')}
                </AppText>
              </View>

              <Animated.View
                style={[
                  styles.caption,
                  {
                    opacity: textIn,
                    transform: [
                      { translateY: Animated.multiply(Animated.subtract(1, textIn), 24) },
                    ],
                  },
                ]}
              >
                <View style={styles.captionRow}>
                  {s?.logo_url ? <Image source={{ uri: s.logo_url }} style={styles.logo} /> : null}
                  <View style={{ flex: 1, gap: 2 }}>
                    <AppText variant="h2" color={palette.white} numberOfLines={1}>
                      {title}
                    </AppText>
                    {subtitle ? (
                      <View style={styles.subRow}>
                        {slide.kind === 'store' && slide.percent ? (
                          <View style={styles.offPill}>
                            <Ionicons name="pricetag" size={11} color={palette.white} />
                            <AppText variant="small" color={palette.white} style={styles.bold}>
                              {subtitle}
                            </AppText>
                          </View>
                        ) : (
                          <AppText variant="caption" color={palette.white} numberOfLines={1}>
                            {subtitle}
                          </AppText>
                        )}
                        {s ? (
                          <AppText variant="small" color="rgba(255,255,255,0.9)">
                            {s.rating_count ? `★ ${s.rating_avg.toFixed(1)}  ·  ` : ''}
                            {t('home.minutes', { minutes: s.eta_minutes })}
                          </AppText>
                        ) : null}
                      </View>
                    ) : null}
                  </View>
                  {b?.action !== 'none' ? (
                    <View style={styles.cta}>
                      <AppText
                        variant="small"
                        color={theme.colors.primaryPressed}
                        style={styles.bold}
                      >
                        {t('carousel.orderNow')}
                      </AppText>
                    </View>
                  ) : null}
                </View>
              </Animated.View>
            </Pressable>
          );
        })}
      </Animated.ScrollView>

      {slides.length > 1 ? (
        <View style={styles.dots} pointerEvents="none">
          {slides.map((slide, i) => {
            const dotWidth = width
              ? scrollX.interpolate({
                  inputRange: range(i),
                  outputRange: [6, 20, 6],
                  extrapolate: 'clamp',
                })
              : 6;
            const opacity = width
              ? scrollX.interpolate({
                  inputRange: range(i),
                  outputRange: [0.5, 1, 0.5],
                  extrapolate: 'clamp',
                })
              : 1;
            return (
              <Animated.View key={slide.key} style={[styles.dot, { width: dotWidth, opacity }]} />
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { height: SLIDER_HEIGHT, backgroundColor: palette.brandDark },
  slide: { height: SLIDER_HEIGHT, overflow: 'hidden', justifyContent: 'flex-end' },
  sponsored: {
    position: 'absolute',
    top: theme.spacing.md,
    left: theme.spacing.lg,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: 3,
    borderRadius: theme.radii.pill,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  sponsoredText: { fontWeight: '700', letterSpacing: 0.3 },
  // Room at the bottom for the search bar that overlaps the slider.
  caption: { paddingHorizontal: theme.spacing.lg, paddingBottom: 44 },
  captionRow: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md },
  logo: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 2,
    borderColor: palette.white,
    backgroundColor: palette.white,
  },
  subRow: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm, flexWrap: 'wrap' },
  offPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: 2,
    borderRadius: theme.radii.pill,
    backgroundColor: palette.brand,
  },
  bold: { fontWeight: '800' },
  cta: {
    paddingHorizontal: theme.spacing.md,
    paddingVertical: 8,
    borderRadius: theme.radii.pill,
    backgroundColor: palette.white,
  },
  dots: {
    position: 'absolute',
    top: theme.spacing.md + 6,
    right: theme.spacing.lg,
    flexDirection: 'row',
    gap: 4,
  },
  dot: { height: 6, borderRadius: 3, backgroundColor: palette.white },
});
