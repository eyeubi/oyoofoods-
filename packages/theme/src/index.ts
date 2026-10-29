import { lightColors, type ColorScheme } from './colors';
import { fontSizes, fontWeights, minTouchTarget, radii, spacing, typography } from './tokens';

export * from './colors';
export * from './tokens';
export * from './contrast';

export const theme = {
  colors: lightColors,
  spacing,
  radii,
  fontSizes,
  fontWeights,
  typography,
  minTouchTarget,
} as const;

export type Theme = typeof theme & { colors: ColorScheme };

export const BRAND_NAME = 'Oyoo Foods';
