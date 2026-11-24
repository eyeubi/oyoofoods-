import { Alert as NativeAlert } from 'react-native';
import { router } from 'expo-router';
import type { HomeBanner } from '@oyoo/api-client';
import { useT } from '@oyoo/ui';

/**
 * What tapping a banner set by the Oyoo team does: open its restaurant or show its promo code.
 * The banners themselves are shown in the home slider (components/home/HeroCarousel).
 */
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
