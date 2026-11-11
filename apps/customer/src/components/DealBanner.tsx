import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { StoreDeal } from '@oyoo/api-client';
import { formatMoney } from '@oyoo/domain';
import { funPalette, theme } from '@oyoo/theme';
import { AppText, useT } from '@oyoo/ui';
import { Gradient } from '@/components/home/Decor';
import { dealPercent } from '@/state/deals';

/** The restaurant's deal at the top of its menu: "20% off your order", with its conditions. */
export function DealBanner({ deal, currency }: { deal: StoreDeal; currency: string }) {
  const t = useT();
  const terms = [
    deal.min_subtotal > 0
      ? t('deal.minOrder', { amount: formatMoney(deal.min_subtotal, currency) })
      : null,
    deal.max_discount ? t('deal.upTo', { amount: formatMoney(deal.max_discount, currency) }) : null,
    deal.ends_at
      ? t('deal.until', {
          time: new Date(deal.ends_at).toLocaleString([], {
            day: 'numeric',
            month: 'short',
            hour: '2-digit',
            minute: '2-digit',
          }),
        })
      : null,
  ].filter(Boolean) as string[];
  return (
    <View style={styles.card} testID="deal-banner">
      <Gradient colors={funPalette.gradients[1]!} />
      <View style={styles.icon}>
        <Ionicons name="pricetag" size={20} color={funPalette.gradients[1]![0]} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <AppText variant="h3" color={theme.colors.onPrimary}>
          {t('deal.title', { percent: dealPercent(deal) ?? 0 })}
        </AppText>
        <AppText variant="small" color={theme.colors.onPrimary}>
          {terms.length ? terms.join(' · ') : t('deal.automatic')}
        </AppText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
    padding: theme.spacing.md,
    borderRadius: theme.radii.lg,
    overflow: 'hidden',
  },
  icon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: theme.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
