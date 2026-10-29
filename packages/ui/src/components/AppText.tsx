import { Text, type TextProps } from 'react-native';
import { theme, type TypographyVariant } from '@oyoo/theme';

export interface AppTextProps extends TextProps {
  variant?: TypographyVariant;
  color?: string;
  muted?: boolean;
  center?: boolean;
}

export function AppText({ variant = 'body', color, muted, center, style, ...rest }: AppTextProps) {
  return (
    <Text
      {...rest}
      style={[
        theme.typography[variant],
        { color: color ?? (muted ? theme.colors.textMuted : theme.colors.text) },
        center && { textAlign: 'center' },
        style,
      ]}
    />
  );
}
