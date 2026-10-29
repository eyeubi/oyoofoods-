/**
 * Oyoo Foods brand palette. This is the only place brand colors are defined;
 * apps and components must import from here instead of hard-coding hex values.
 */
export const palette = {
  brand: '#FF322E',
  brandDark: '#D91F1B',
  brandLight: '#FFE5E4',
  white: '#FFFFFF',
  black: '#000000',
  textDark: '#1F2937',
  textSecondary: '#6B7280',
  backgroundLight: '#F5F5F5',
  border: '#E5E7EB',
  gray100: '#F3F4F6',
  gray300: '#D1D5DB',
  gray500: '#6B7280',
  gray800: '#1F2937',
  gray900: '#111827',
  // Semantic colors chosen for >= 4.5:1 contrast against white when used as text.
  success: '#15803D',
  successLight: '#DCFCE7',
  warning: '#B45309',
  warningLight: '#FEF3C7',
  error: '#B91C1C',
  errorLight: '#FEE2E2',
  info: '#1D4ED8',
  infoLight: '#DBEAFE',
} as const;

export interface ColorScheme {
  primary: string;
  primaryPressed: string;
  primarySoft: string;
  onPrimary: string;
  background: string;
  surface: string;
  text: string;
  textMuted: string;
  border: string;
  success: string;
  successSoft: string;
  warning: string;
  warningSoft: string;
  error: string;
  errorSoft: string;
  info: string;
  infoSoft: string;
  overlay: string;
}

export const lightColors: ColorScheme = {
  primary: palette.brand,
  primaryPressed: palette.brandDark,
  primarySoft: palette.brandLight,
  onPrimary: palette.white,
  background: palette.backgroundLight,
  surface: palette.white,
  text: palette.textDark,
  textMuted: palette.textSecondary,
  border: palette.border,
  success: palette.success,
  successSoft: palette.successLight,
  warning: palette.warning,
  warningSoft: palette.warningLight,
  error: palette.error,
  errorSoft: palette.errorLight,
  info: palette.info,
  infoSoft: palette.infoLight,
  overlay: 'rgba(17, 24, 39, 0.5)',
};
