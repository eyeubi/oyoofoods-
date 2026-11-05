import { Text, type TextProps } from 'react-native';
import { theme, type TypographyVariant } from '@oyoo/theme';
import { useI18n } from '../i18n/I18nProvider';

export interface AppTextProps extends TextProps {
  variant?: TypographyVariant;
  color?: string;
  muted?: boolean;
  center?: boolean;
}

export function AppText({ variant = 'body', color, muted, center, style, ...rest }: AppTextProps) {
  const { isRTL } = useI18n();
  return (
    <Text
      {...rest}
      style={[
        theme.typography[variant],
        { color: color ?? (muted ? theme.colors.textMuted : theme.colors.text) },
        center ? { textAlign: 'center' } : isRTL && { textAlign: 'right', writingDirection: 'rtl' },
        style,
      ]}
    />
  );
}
