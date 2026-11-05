import { Pressable, StyleSheet, View } from 'react-native';
import { formatMoney } from '@oyoo/domain';
import { theme } from '@oyoo/theme';
import { AppText, type AppTextProps } from './AppText';
import { useT } from '../i18n/I18nProvider';

export function Chip({
  label,
  selected = false,
  onPress,
  accessibilityHint,
}: {
  label: string;
  selected?: boolean;
  onPress: () => void;
  accessibilityHint?: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityHint={accessibilityHint}
      style={({ pressed }) => [
        styles.chip,
        selected && styles.chipSelected,
        pressed && !selected && { backgroundColor: theme.colors.primarySoft },
      ]}
    >
      <AppText variant="caption" color={selected ? theme.colors.onPrimary : theme.colors.text}>
        {label}
      </AppText>
    </Pressable>
  );
}

export function QuantityStepper({
  value,
  onChange,
  min = 1,
  max = 50,
  label: given,
}: {
  value: number;
  onChange: (next: number) => void;
  min?: number;
  max?: number;
  label?: string;
}) {
  const t = useT();
  const label = given ?? t('common.quantity');
  return (
    <View style={styles.stepper} accessibilityLabel={`${label}: ${value}`}>
      <StepButton
        symbol="−"
        label={t('common.decrease', { label: label.toLowerCase() })}
        disabled={value <= min}
        onPress={() => onChange(value - 1)}
      />
      <AppText variant="bodyStrong" style={styles.stepValue}>
        {value}
      </AppText>
      <StepButton
        symbol="+"
        label={t('common.increase', { label: label.toLowerCase() })}
        disabled={value >= max}
        onPress={() => onChange(value + 1)}
      />
    </View>
  );
}

function StepButton({
  symbol,
  label,
  disabled,
  onPress,
}: {
  symbol: string;
  label: string;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      style={({ pressed }) => [
        styles.stepButton,
        pressed && { backgroundColor: theme.colors.primarySoft },
        disabled && { opacity: 0.4 },
      ]}
    >
      <AppText variant="h3" color={theme.colors.primaryPressed}>
        {symbol}
      </AppText>
    </Pressable>
  );
}

/** Displays minor units in the platform currency. */
export function Money({
  amount,
  currency,
  ...rest
}: { amount: number; currency: string } & AppTextProps) {
  return <AppText {...rest}>{formatMoney(amount, currency)}</AppText>;
}

export function Divider() {
  return <View style={styles.divider} />;
}

export function Row({
  children,
  gap = 'sm',
}: {
  children: React.ReactNode;
  gap?: keyof typeof theme.spacing;
}) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing[gap] }}>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  chip: {
    minHeight: 36,
    paddingHorizontal: theme.spacing.md,
    borderRadius: theme.radii.pill,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.surface,
    justifyContent: 'center',
  },
  chipSelected: { backgroundColor: theme.colors.primary, borderColor: theme.colors.primary },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.radii.pill,
    alignSelf: 'flex-start',
  },
  stepButton: {
    width: theme.minTouchTarget,
    height: theme.minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: theme.radii.pill,
  },
  stepValue: { minWidth: 28, textAlign: 'center' },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: theme.colors.border,
    alignSelf: 'stretch',
  },
});
