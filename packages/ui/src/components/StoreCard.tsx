import { Pressable, StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import type { StoreSummary } from '@oyoo/api-client';
import { formatMoney } from '@oyoo/domain';
import { theme } from '@oyoo/theme';
import { AppText } from './AppText';
import { Badge } from './StatusBadge';
import { useT } from '../i18n/I18nProvider';

export function StoreCard({
  store,
  currency,
  onPress,
}: {
  store: StoreSummary;
  currency: string;
  onPress: () => void;
}) {
  const t = useT();
  const meta = [
    store.rating_count > 0
      ? `★ ${store.rating_avg.toFixed(1)} (${store.rating_count})`
      : t('store.new'),
    t('store.eta', { from: store.eta_minutes, to: store.eta_minutes + 10 }),
    store.delivery_fee !== null
      ? t('store.deliveryFee', { fee: formatMoney(store.delivery_fee, currency) })
      : null,
  ].filter(Boolean);

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${store.name}${store.is_open ? '' : `, ${t('store.closedNow')}`}. ${meta.join(', ')}`}
      style={({ pressed }) => [styles.card, pressed && { opacity: 0.85 }]}
    >
      <View>
        {store.cover_url ? (
          <Image
            source={store.cover_url}
            style={styles.cover}
            contentFit="cover"
            transition={150}
          />
        ) : (
          <View style={[styles.cover, styles.coverPlaceholder]}>
            <AppText variant="h2" color={theme.colors.primaryPressed}>
              {store.name.charAt(0)}
            </AppText>
          </View>
        )}
        {!store.is_open ? (
          <View style={styles.closedOverlay}>
            <Badge label={t('store.closedNow')} tone="neutral" />
          </View>
        ) : null}
      </View>
      <View style={styles.body}>
        <AppText variant="h3" numberOfLines={1}>
          {store.name}
        </AppText>
        {store.description ? (
          <AppText variant="caption" muted numberOfLines={1}>
            {store.description}
          </AppText>
        ) : null}
        <AppText variant="small" muted>
          {meta.join('  ·  ')}
        </AppText>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radii.lg,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.colors.border,
  },
  cover: { height: 140, width: '100%' },
  coverPlaceholder: {
    backgroundColor: theme.colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closedOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: theme.colors.overlay,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: { padding: theme.spacing.md, gap: theme.spacing.xxs },
});
