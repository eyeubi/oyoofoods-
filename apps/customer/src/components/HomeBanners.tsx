import { useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  Alert as NativeAlert,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { router } from 'expo-router';
import { Image } from 'expo-image';
import type { HomeBanner } from '@oyoo/api-client';
import { funPalette, theme } from '@oyoo/theme';
import { AppText, useT } from '@oyoo/ui';
import { Gradient } from './home/Decor';

const AUTOPLAY_MS = 4500;

/** What tapping a banner does: open its restaurant or show its promo code. */
export function useOpenBanner() {
  const t = useT();
  return (b: HomeBanner) => {
    if (b.action === 'store' && b.store_id) {
      router.push({ pathname: '/store/[id]', params: { id: b.store_id } });
    } else if (b.action === 'promo' && b.promo_code) {
      NativeAlert.alert(b.title, t('banner.useCode', { code: b.promo_code }));
    }
  };
}

/** Promotional banners set by the Oyoo team: full-width slides that move on by themselves. */
export function HomeBanners({ banners }: { banners: HomeBanner[] }) {
  const t = useT();
  const open = useOpenBanner();
  const [width, setWidth] = useState(0);
  const [index, setIndex] = useState(0);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);

  useEffect(() => {
    if (banners.length < 2 || !width) return;
    const timer = setInterval(() => {
      setIndex((i) => {
        const next = (i + 1) % banners.length;
        scroll.current?.scrollTo({ x: next * width, animated: true });
        return next;
      });
    }, AUTOPLAY_MS);
    return () => clearInterval(timer);
  }, [banners.length, width]);

  if (!banners.length) return null;

  const onScrollEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (width) setIndex(Math.round(e.nativeEvent.contentOffset.x / width));
  };

  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ gap: theme.spacing.sm }}>
      <ScrollView
        ref={scroll}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={onScrollEnd}
      >
        {banners.map((b, i) => (
          <Pressable
            key={b.id}
            onPress={() => open(b)}
            disabled={b.action === 'none'}
            accessibilityRole={b.action === 'none' ? 'image' : 'button'}
            accessibilityLabel={[b.title, b.subtitle].filter(Boolean).join('. ')}
            style={[styles.banner, { width: width || 1 }]}
          >
            {b.image_url ? (
              <Image source={b.image_url} style={StyleSheet.absoluteFill} contentFit="cover" />
            ) : (
              <Gradient colors={funPalette.gradients[i % funPalette.gradients.length]!} />
            )}
            <View style={[styles.text, b.image_url ? styles.overlay : null]}>
              <AppText variant="h3" color={theme.colors.onPrimary}>
                {b.title}
              </AppText>
              {b.subtitle ? (
                <AppText variant="caption" color={theme.colors.onPrimary}>
                  {b.subtitle}
                </AppText>
              ) : null}
              {b.action === 'promo' && b.promo_code ? (
                <View style={styles.code}>
                  <AppText variant="small" color={theme.colors.primaryPressed}>
                    {t('banner.code', { code: b.promo_code })}
                  </AppText>
                </View>
              ) : null}
            </View>
          </Pressable>
        ))}
      </ScrollView>
      {banners.length > 1 ? (
        <View style={styles.dots}>
          {banners.map((b, i) => (
            <View key={b.id} style={[styles.dot, i === index && styles.dotActive]} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    height: 160,
    borderRadius: 22,
    overflow: 'hidden',
    backgroundColor: theme.colors.primary,
    justifyContent: 'flex-end',
  },
  text: { padding: theme.spacing.lg, gap: 2 },
  overlay: { backgroundColor: 'rgba(17, 24, 39, 0.45)' },
  code: {
    alignSelf: 'flex-start',
    marginTop: theme.spacing.xs,
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radii.pill,
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: 2,
  },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 6 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: theme.colors.border },
  dotActive: { width: 22, backgroundColor: theme.colors.primary },
});
