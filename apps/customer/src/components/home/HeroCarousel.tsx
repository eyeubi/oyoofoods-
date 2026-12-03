import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import {
  Animated,
  Image as RNImage,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type ImageSourcePropType,
} from 'react-native';
import { router } from 'expo-router';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import type { Combo, HomeBanner, StoreSummary } from '@oyoo/api-client';
import { funPalette, palette, theme } from '@oyoo/theme';
import { AppText, FOOD_PHOTOS, useT } from '@oyoo/ui';
import { useOpenBanner } from '@/components/HomeBanners';
import { MART_CATEGORY } from './HomeShop';
import { Gradient } from './Decor';

const AUTOPLAY_MS = 4200;
const HEIGHT = 176;

type Slide =
  | { kind: 'banner'; key: string; banner: HomeBanner }
  | {
      kind: 'promo';
      key: string;
      kicker?: string;
      title: string;
      body: string;
      cta: string;
      photo: ImageSourcePropType;
      mart?: boolean;
      onPress: () => void;
    };

/**
 * The slider near the top of the home screen. It mixes banners set by the Oyoo team with live
 * combo deals and a few highlights, moves on by itself and follows the finger when swiped.
 */
export function HeroCarousel({
  banners,
  combos,
  stores,
  onBrand = false,
}: {
  banners: HomeBanner[];
  /** Combo deals, best saving first. */
  combos: Combo[];
  stores: Map<string, StoreSummary>;
  /** Inside the orange header: deeper slide colours, a light edge and white page dots. */
  onBrand?: boolean;
}) {
  const t = useT();
  const openBanner = useOpenBanner();
  const [width, setWidth] = useState(0);
  const scrollX = useRef(new Animated.Value(0)).current;
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const index = useRef(0);
  const touching = useRef(false);

  const slides = useMemo<Slide[]>(() => {
    const list: Slide[] = banners.map((b) => ({ kind: 'banner', key: `b-${b.id}`, banner: b }));
    combos.slice(0, 3).forEach((c, i) => {
      const s = stores.get(c.store_id);
      const cover = c.image_url ?? s?.cover_url;
      list.push({
        kind: 'promo',
        key: `c-${c.id}`,
        kicker: c.percent > 0 ? t('carousel.off', { percent: c.percent }) : t('combo.tag'),
        title: c.name,
        body: t('carousel.at', { store: s?.name ?? '' }),
        cta: t('carousel.orderNow'),
        // The deal's own photo, else the restaurant's.
        photo: cover ? { uri: cover } : FOOD_PHOTOS.plates[(i + 1) % FOOD_PHOTOS.plates.length]!,
        onPress: () =>
          router.push({ pathname: '/product/[id]', params: { id: c.id, storeId: c.store_id } }),
      });
    });
    list.push(
      {
        kind: 'promo',
        key: 'mart',
        title: t('carousel.martTitle'),
        body: t('carousel.martBody'),
        cta: t('carousel.shopNow'),
        photo: FOOD_PHOTOS.mart[0]!,
        mart: true,
        onPress: () => router.push({ pathname: '/search', params: { category: MART_CATEGORY } }),
      },
      {
        kind: 'promo',
        key: 'top',
        title: t('carousel.topTitle'),
        body: t('carousel.topBody'),
        cta: t('carousel.explore'),
        photo: FOOD_PHOTOS.plates[0]!,
        onPress: () => router.push({ pathname: '/search', params: { sort: 'rating' } }),
      },
      {
        kind: 'promo',
        key: 'cod',
        title: t('carousel.codTitle'),
        body: t('carousel.codBody'),
        cta: t('carousel.orderNow'),
        photo: FOOD_PHOTOS.plates[3]!,
        onPress: () => router.push('/search'),
      },
    );
    return list;
  }, [banners, combos, stores, t]);

  // Move to the next slide every few seconds, unless a finger is on the slider.
  useEffect(() => {
    if (slides.length < 2 || !width) return;
    const timer = setInterval(() => {
      if (touching.current) return;
      index.current = (index.current + 1) % slides.length;
      scroll.current?.scrollTo({ x: index.current * width, animated: true });
    }, AUTOPLAY_MS);
    return () => clearInterval(timer);
  }, [slides.length, width]);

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
          const inputRange = range(i);
          // The card shrinks a little as it slides away and the photo moves slower than the card.
          const scale = width
            ? scrollX.interpolate({ inputRange, outputRange: [0.9, 1, 0.9], extrapolate: 'clamp' })
            : 1;
          const drift = width
            ? scrollX.interpolate({ inputRange, outputRange: [-70, 0, 70], extrapolate: 'clamp' })
            : 0;
          return (
            <View
              key={slide.key}
              style={{ width: width || 1, paddingHorizontal: theme.spacing.lg }}
            >
              <Animated.View style={{ transform: [{ scale }] }}>
                {slide.kind === 'banner' ? (
                  <BannerSlide
                    banner={slide.banner}
                    index={i}
                    onBrand={onBrand}
                    onPress={openBanner}
                  />
                ) : (
                  <Pressable
                    onPress={slide.onPress}
                    accessibilityRole="button"
                    accessibilityLabel={`${slide.title}. ${slide.body}`}
                    style={[styles.card, onBrand && styles.cardOnBrand]}
                  >
                    <Gradient colors={slideColors(i, onBrand)} />
                    <View style={styles.ring} />
                    <Animated.View
                      style={[styles.photoWrap, { transform: [{ translateX: drift }] }]}
                    >
                      {slide.mart ? (
                        <View style={styles.martStack}>
                          {FOOD_PHOTOS.mart.map((src, k) => (
                            <RNImage
                              key={k}
                              source={src}
                              style={[styles.martItem, MART_SPOTS[k]]}
                            />
                          ))}
                        </View>
                      ) : (
                        <RNImage source={slide.photo} style={styles.photo} />
                      )}
                    </Animated.View>
                    <View style={styles.text}>
                      {slide.kicker ? (
                        <View style={styles.kicker}>
                          <Ionicons name="flash" size={12} color={palette.white} />
                          <AppText variant="small" color={palette.white}>
                            {slide.kicker}
                          </AppText>
                        </View>
                      ) : null}
                      <AppText variant="h2" color={palette.white} numberOfLines={2}>
                        {slide.title}
                      </AppText>
                      <AppText variant="caption" color={palette.white} numberOfLines={2}>
                        {slide.body}
                      </AppText>
                      <View style={styles.cta}>
                        <AppText variant="small" color={theme.colors.primaryPressed}>
                          {slide.cta}
                        </AppText>
                        <Ionicons
                          name="arrow-forward"
                          size={14}
                          color={theme.colors.primaryPressed}
                        />
                      </View>
                    </View>
                  </Pressable>
                )}
              </Animated.View>
            </View>
          );
        })}
      </Animated.ScrollView>

      {slides.length > 1 ? (
        <View style={styles.dots}>
          {slides.map((slide, i) => {
            const inputRange = range(i);
            const dotWidth = width
              ? scrollX.interpolate({ inputRange, outputRange: [7, 24, 7], extrapolate: 'clamp' })
              : 7;
            const opacity = width
              ? scrollX.interpolate({
                  inputRange,
                  outputRange: [0.35, 1, 0.35],
                  extrapolate: 'clamp',
                })
              : 1;
            return (
              <Animated.View
                key={slide.key}
                style={[styles.dot, onBrand && styles.dotOnBrand, { width: dotWidth, opacity }]}
              />
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

const MART_SPOTS = [
  { right: 70, top: 6 },
  { right: 8, top: 34 },
  { right: 92, top: 78 },
  { right: 30, top: 96 },
];

/** Slide colours: on the orange header only the deeper oranges, so a slide stands out. */
function slideColors(i: number, onBrand: boolean) {
  const g = funPalette.gradients;
  return onBrand ? (i % 2 ? g[2] : g[4]) : g[i % g.length]!;
}

function BannerSlide({
  banner: b,
  index,
  onBrand,
  onPress,
}: {
  banner: HomeBanner;
  index: number;
  onBrand: boolean;
  onPress: (b: HomeBanner) => void;
}) {
  const t = useT();
  return (
    <Pressable
      onPress={() => onPress(b)}
      disabled={b.action === 'none'}
      accessibilityRole={b.action === 'none' ? 'image' : 'button'}
      accessibilityLabel={[b.title, b.subtitle].filter(Boolean).join('. ')}
      style={[styles.card, styles.bannerCard, onBrand && styles.cardOnBrand]}
    >
      {b.image_url ? (
        <Image source={b.image_url} style={StyleSheet.absoluteFill} contentFit="cover" />
      ) : (
        <Gradient colors={slideColors(index, onBrand)} />
      )}
      <View style={[styles.text, b.image_url ? styles.overlay : null]}>
        <AppText variant="h2" color={palette.white} numberOfLines={2}>
          {b.title}
        </AppText>
        {b.subtitle ? (
          <AppText variant="caption" color={palette.white} numberOfLines={2}>
            {b.subtitle}
          </AppText>
        ) : null}
        {b.action === 'promo' && b.promo_code ? (
          <View style={styles.cta}>
            <AppText variant="small" color={theme.colors.primaryPressed}>
              {t('banner.code', { code: b.promo_code })}
            </AppText>
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: theme.spacing.sm },
  card: {
    height: HEIGHT,
    borderRadius: 24,
    overflow: 'hidden',
    backgroundColor: theme.colors.primary,
    justifyContent: 'center',
  },
  bannerCard: { justifyContent: 'flex-end' },
  ring: {
    position: 'absolute',
    right: -60,
    top: -40,
    width: 240,
    height: 240,
    borderRadius: 120,
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  photoWrap: { position: 'absolute', right: -28, top: 10, bottom: 10, justifyContent: 'center' },
  photo: {
    width: 158,
    height: 158,
    borderRadius: 79,
    borderWidth: 4,
    borderColor: 'rgba(255,255,255,0.85)',
  },
  martStack: { width: 170, height: 156 },
  martItem: { position: 'absolute', width: 70, height: 70, resizeMode: 'contain' },
  text: { padding: theme.spacing.lg, gap: 4, maxWidth: '64%' },
  overlay: { backgroundColor: 'rgba(17, 24, 39, 0.45)', maxWidth: '100%' },
  kicker: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'flex-start',
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: 2,
    borderRadius: theme.radii.pill,
    backgroundColor: 'rgba(0,0,0,0.22)',
  },
  cta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'flex-start',
    marginTop: theme.spacing.xs,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: 6,
    borderRadius: theme.radii.pill,
    backgroundColor: palette.white,
  },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 4 },
  dot: { height: 7, borderRadius: 4, backgroundColor: theme.colors.primary },
  dotOnBrand: { backgroundColor: palette.white },
  cardOnBrand: { borderWidth: 2, borderColor: 'rgba(255,255,255,0.35)' },
});
