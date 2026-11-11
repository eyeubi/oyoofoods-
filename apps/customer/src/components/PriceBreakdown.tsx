import { StyleSheet, View } from 'react-native';
import { formatMoney } from '@oyoo/domain';
import { theme } from '@oyoo/theme';
import { AppText, Divider, useT } from '@oyoo/ui';

export interface Breakdown {
  subtotal: number;
  discount: number;
  deliveryFee: number;
  serviceFee: number;
  tax: number;
  /** Rider tip; shown only when there is one. */
  tip?: number;
  total: number;
}

export function PriceBreakdown({
  value,
  currency,
  discountLabel,
}: {
  value: Breakdown;
  currency: string;
  /** Names the discount, e.g. "Restaurant deal (20% off)". */
  discountLabel?: string;
}) {
  const t = useT();
  const rows: Array<[string, number]> = [
    [t('price.subtotal'), value.subtotal],
    ...(value.discount
      ? ([[discountLabel ?? t('price.discount'), -value.discount]] as Array<[string, number]>)
      : []),
    [t('price.deliveryFee'), value.deliveryFee],
    [t('price.serviceFee'), value.serviceFee],
    [t('price.tax'), value.tax],
    ...(value.tip ? ([[t('price.tip'), value.tip]] as Array<[string, number]>) : []),
  ];
  return (
    <View style={{ gap: theme.spacing.xs }}>
      {rows.map(([label, amount]) => (
        <View key={label} style={styles.row}>
          <AppText muted>{label}</AppText>
          <AppText color={amount < 0 ? theme.colors.success : undefined}>
            {amount < 0 ? `−${formatMoney(-amount, currency)}` : formatMoney(amount, currency)}
          </AppText>
        </View>
      ))}
      <Divider />
      <View style={styles.row}>
        <AppText variant="bodyStrong">{t('price.total')}</AppText>
        <AppText variant="bodyStrong">{formatMoney(value.total, currency)}</AppText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'space-between' },
});
