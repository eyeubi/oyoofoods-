import { useEffect, useRef, useState } from 'react';
import { Animated, Modal, Platform, Pressable, StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import type { HomeBanner } from '@oyoo/api-client';
import { funPalette, theme } from '@oyoo/theme';
import { AppText, Button, useT } from '@oyoo/ui';
import { useOpenBanner } from '../HomeBanners';
import { Gradient } from './Decor';

const STORAGE_KEY = 'oyoo.promoPopupDay';
const SHOW_AFTER_MS = 1200;
/** Once per app run, so it does not come back every time someone returns to the home tab. */
let shownThisRun = false;

const today = () => new Date().toISOString().slice(0, 10);

/**
 * "Today's deal": the first home banner as a popup, at most once a day. Nothing is shown when the
 * Oyoo team has no active banner.
 */
export function PromoPopup({ banners }: { banners: HomeBanner[] }) {
  const t = useT();
  const open = useOpenBanner();
  const [visible, setVisible] = useState(false);
  const scale = useRef(new Animated.Value(0)).current;
  const banner = banners[0];

  useEffect(() => {
    if (!banner || shownThisRun) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      const last = await AsyncStorage.getItem(STORAGE_KEY).catch(() => null);
      if (cancelled || last === today()) return;
      shownThisRun = true;
      void AsyncStorage.setItem(STORAGE_KEY, today()).catch(() => undefined);
      setVisible(true);
      Animated.spring(scale, {
        toValue: 1,
        friction: 6,
        tension: 80,
        useNativeDriver: Platform.OS !== 'web',
      }).start();
    }, SHOW_AFTER_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [banner, scale]);

  if (!banner || !visible) return null;

  const close = () => setVisible(false);
  const act = () => {
    close();
    open(banner);
  };

  return (
    <Modal transparent animationType="fade" visible onRequestClose={close}>
      <Pressable style={styles.backdrop} onPress={close} accessibilityLabel={t('home.popup.close')}>
        <Animated.View
          style={[
            styles.card,
            {
              opacity: scale.interpolate({
                inputRange: [0, 1],
                outputRange: [0, 1],
                extrapolate: 'clamp',
              }),
              transform: [
                { scale: scale.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1] }) },
              ],
            },
          ]}
        >
          {/* Stops taps on the card from closing it. */}
          <Pressable onPress={() => undefined} accessible={false}>
            <View style={styles.media}>
              {banner.image_url ? (
                <Image
                  source={banner.image_url}
                  style={StyleSheet.absoluteFill}
                  contentFit="cover"
                />
              ) : (
                <Gradient colors={funPalette.gradients[1]} />
              )}
              <View style={styles.tag}>
                <Ionicons name="flame" size={14} color={theme.colors.onPrimary} />
                <AppText variant="small" color={theme.colors.onPrimary}>
                  {t('home.popup.tag')}
                </AppText>
              </View>
            </View>
            <View style={styles.body}>
              <AppText variant="h2" center>
                {banner.title}
              </AppText>
              {banner.subtitle ? (
                <AppText muted center>
                  {banner.subtitle}
                </AppText>
              ) : null}
              {banner.action === 'promo' && banner.promo_code ? (
                <View style={styles.code}>
                  <AppText variant="bodyStrong" color={theme.colors.primaryPressed}>
                    {t('banner.code', { code: banner.promo_code })}
                  </AppText>
                </View>
              ) : null}
              <Button
                title={banner.action === 'none' ? t('home.popup.ok') : t('home.popup.cta')}
                onPress={banner.action === 'none' ? close : act}
              />
            </View>
          </Pressable>
          <Pressable
            onPress={close}
            accessibilityRole="button"
            accessibilityLabel={t('home.popup.close')}
            hitSlop={10}
            style={styles.close}
            testID="promo-popup-close"
          >
            <Ionicons name="close" size={20} color={theme.colors.text} />
          </Pressable>
        </Animated.View>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(17, 24, 39, 0.6)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: theme.spacing.xl,
  },
  card: {
    width: '100%',
    maxWidth: 360,
    borderRadius: 28,
    overflow: 'hidden',
    backgroundColor: theme.colors.surface,
  },
  media: { height: 190, justifyContent: 'flex-end', padding: theme.spacing.md },
  tag: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: theme.colors.primary,
    borderRadius: theme.radii.pill,
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: 4,
  },
  body: { padding: theme.spacing.lg, gap: theme.spacing.md },
  code: {
    alignSelf: 'center',
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: theme.colors.primary,
    borderRadius: theme.radii.md,
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.sm,
  },
  close: {
    position: 'absolute',
    top: theme.spacing.md,
    right: theme.spacing.md,
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: theme.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
