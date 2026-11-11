import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { formatMoney } from '@oyoo/domain';
import { funPalette, theme } from '@oyoo/theme';
import { AppText, Card, Chip, useT } from '@oyoo/ui';

/** Tip choices in minor units (PKR paisa): Rs 50, 100, 150 and 200. */
export const TIP_OPTIONS = [5000, 10000, 15000, 20000] as const;

/** "Tip your rider" card at checkout. The whole tip is paid to the rider on delivery. */
export function TipPicker({
  value,
  onChange,
  currency,
}: {
  value: number;
  onChange: (tip: number) => void;
  currency: string;
}) {
  const t = useT();
  return (
    <Card>
      <View style={styles.head}>
        <View style={styles.icon}>
          <Ionicons name="heart" size={18} color={funPalette.tiles[0].fg} />
        </View>
        <View style={{ flex: 1 }}>
          <AppText variant="h3">{t('checkout.tipTitle')}</AppText>
          <AppText variant="small" muted>
            {t('checkout.tipBody')}
          </AppText>
        </View>
      </View>
      <View style={styles.chips} testID="tip-picker">
        <Chip label={t('checkout.noTip')} selected={value === 0} onPress={() => onChange(0)} />
        {TIP_OPTIONS.map((amount) => (
          <Chip
            key={amount}
            label={formatMoney(amount, currency)}
            selected={value === amount}
            onPress={() => onChange(amount)}
          />
        ))}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md },
  icon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: funPalette.tiles[0].bg,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm },
});
