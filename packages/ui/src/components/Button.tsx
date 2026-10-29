import { ActivityIndicator, Pressable, StyleSheet, View, type ViewStyle } from 'react-native';
import { theme } from '@oyoo/theme';
import { AppText } from './AppText';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

export interface ButtonProps {
  title: string;
  onPress: () => void;
  variant?: ButtonVariant;
  loading?: boolean;
  disabled?: boolean;
  fullWidth?: boolean;
  accessibilityHint?: string;
  style?: ViewStyle;
  testID?: string;
}

const variants: Record<ButtonVariant, { bg: string; pressed: string; fg: string; border: string }> =
  {
    primary: {
      bg: theme.colors.primary,
      pressed: theme.colors.primaryPressed,
      fg: theme.colors.onPrimary,
      border: theme.colors.primary,
    },
    secondary: {
      bg: theme.colors.surface,
      pressed: theme.colors.primarySoft,
      fg: theme.colors.primaryPressed,
      border: theme.colors.primary,
    },
    ghost: {
      bg: 'transparent',
      pressed: theme.colors.primarySoft,
      fg: theme.colors.primaryPressed,
      border: 'transparent',
    },
    danger: {
      bg: theme.colors.error,
      pressed: theme.colors.error,
      fg: theme.colors.onPrimary,
      border: theme.colors.error,
    },
  };

export function Button({
  title,
  onPress,
  variant = 'primary',
  loading = false,
  disabled = false,
  fullWidth = true,
  accessibilityHint,
  style,
  testID,
}: ButtonProps) {
  const v = variants[variant];
  const inactive = disabled || loading;
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={inactive}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: inactive, busy: loading }}
      style={({ pressed }) => [
        styles.base,
        { backgroundColor: pressed ? v.pressed : v.bg, borderColor: v.border },
        fullWidth && styles.fullWidth,
        inactive && styles.inactive,
        style,
      ]}
    >
      <View style={styles.content}>
        {loading ? (
          <ActivityIndicator color={v.fg} />
        ) : (
          <AppText variant="bodyStrong" color={v.fg}>
            {title}
          </AppText>
        )}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: theme.minTouchTarget + 4,
    borderRadius: theme.radii.md,
    borderWidth: 1.5,
    paddingHorizontal: theme.spacing.lg,
    justifyContent: 'center',
  },
  fullWidth: { alignSelf: 'stretch' },
  inactive: { opacity: 0.55 },
  content: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center' },
});
