import { useEffect, useState } from 'react';
import { Alert as NativeAlert, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { Image } from 'expo-image';
import { listHomeBanners, type HomeBanner } from '@oyoo/api-client';
import { theme } from '@oyoo/theme';
import { AppText, useAuth, useT } from '@oyoo/ui';

/** Promotional banners set by the Oyoo team in the admin dashboard. */
export function HomeBanners() {
  const { client } = useAuth();
  const t = useT();
  const [banners, setBanners] = useState<HomeBanner[]>([]);

  useEffect(() => {
    void listHomeBanners(client).then((r) => r.ok && setBanners(r.data));
  }, [client]);

  if (!banners.length) return null;

  function open(b: HomeBanner) {
    if (b.action === 'store' && b.store_id) {
      router.push({ pathname: '/store/[id]', params: { id: b.store_id } });
    } else if (b.action === 'promo' && b.promo_code) {
      NativeAlert.alert(b.title, t('banner.useCode', { code: b.promo_code }));
    }
  }

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      snapToInterval={292}
      decelerationRate="fast"
      contentContainerStyle={styles.row}
    >
      {banners.map((b) => (
        <Pressable
          key={b.id}
          onPress={() => open(b)}
          disabled={b.action === 'none'}
          accessibilityRole={b.action === 'none' ? 'image' : 'button'}
          accessibilityLabel={[b.title, b.subtitle].filter(Boolean).join('. ')}
          style={styles.banner}
        >
          {b.image_url ? (
            <Image source={b.image_url} style={StyleSheet.absoluteFill} contentFit="cover" />
          ) : null}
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
  );
}

const styles = StyleSheet.create({
  row: { gap: theme.spacing.md },
  banner: {
    width: 280,
    height: 120,
    borderRadius: theme.radii.lg,
    overflow: 'hidden',
    backgroundColor: theme.colors.primary,
    justifyContent: 'flex-end',
  },
  text: { padding: theme.spacing.md, gap: 2 },
  overlay: { backgroundColor: 'rgba(17, 24, 39, 0.45)' },
  code: {
    alignSelf: 'flex-start',
    marginTop: theme.spacing.xs,
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radii.pill,
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: 2,
  },
});
