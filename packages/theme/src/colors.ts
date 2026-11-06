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

/**
 * Playful accents for the customer home (category tiles, promo cards). Each tile pairs a soft
 * background with a text colour that keeps >= 4.5:1 contrast on it; gradients carry white text.
 */
export const funPalette = {
  tiles: [
    { bg: '#FFEDE0', fg: '#9A3412' },
    { bg: '#FFF4CC', fg: '#854D0E' },
    { bg: '#E3F8E8', fg: '#166534' },
    { bg: '#E5EEFF', fg: '#1E40AF' },
    { bg: '#F1E8FF', fg: '#5B21B6' },
    { bg: '#FFE4EE', fg: '#9D174D' },
    { bg: '#DDF5F2', fg: '#115E59' },
  ],
  gradients: [
    ['#FF322E', '#FF8A3D'],
    ['#6D28D9', '#DB2777'],
    ['#0F766E', '#15803D'],
    ['#1D4ED8', '#6D28D9'],
    ['#C2410C', '#DC2626'],
  ],
  star: '#F59E0B',
  fresh: '#16A34A',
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
