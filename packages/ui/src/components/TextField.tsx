import { useState, type ComponentRef, type Ref } from 'react';
import { StyleSheet, TextInput, View, type TextInputProps } from 'react-native';
import { theme } from '@oyoo/theme';
import { AppText } from './AppText';
import { useI18n } from '../i18n/I18nProvider';
import { localizeMessage } from '../i18n/serverMessages';

const LATIN_KEYBOARDS = new Set([
  'email-address',
  'phone-pad',
  'number-pad',
  'decimal-pad',
  'numeric',
  'url',
]);

export interface TextFieldProps extends TextInputProps {
  label: string;
  error?: string | null;
  hint?: string;
  ref?: Ref<ComponentRef<typeof TextInput>>;
}

export function TextField({
  label,
  error,
  hint,
  style,
  onFocus,
  onBlur,
  ref,
  ...rest
}: TextFieldProps) {
  const [focused, setFocused] = useState(false);
  const { isRTL, language } = useI18n();
  const rtlInput =
    isRTL && !rest.secureTextEntry && !LATIN_KEYBOARDS.has(rest.keyboardType ?? 'default');
  const borderColor = error
    ? theme.colors.error
    : focused
      ? theme.colors.primary
      : theme.colors.border;
  return (
    <View style={styles.wrapper}>
      <AppText variant="caption" style={styles.label}>
        {label}
      </AppText>
      <TextInput
        ref={ref}
        accessibilityLabel={label}
        placeholderTextColor={theme.colors.textMuted}
        {...rest}
        onFocus={(e) => {
          setFocused(true);
          onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocused(false);
          onBlur?.(e);
        }}
        style={[
          styles.input,
          { borderColor },
          rtlInput && { textAlign: 'right', writingDirection: 'rtl' },
          style,
        ]}
      />
      {error ? (
        <AppText variant="small" color={theme.colors.error} accessibilityLiveRegion="polite">
          {localizeMessage(error, language)}
        </AppText>
      ) : hint ? (
        <AppText variant="small" muted>
          {hint}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { gap: theme.spacing.xs, alignSelf: 'stretch' },
  label: { fontWeight: theme.fontWeights.semibold },
  input: {
    minHeight: theme.minTouchTarget + 4,
    borderWidth: 1.5,
    borderRadius: theme.radii.md,
    paddingHorizontal: theme.spacing.md,
    fontSize: theme.fontSizes.md,
    color: theme.colors.text,
    backgroundColor: theme.colors.surface,
  },
});
