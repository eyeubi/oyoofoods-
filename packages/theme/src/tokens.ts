export const spacing = { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32, xxxl: 48 } as const;

export const radii = { sm: 6, md: 10, lg: 16, pill: 999 } as const;

export const fontSizes = { xs: 12, sm: 14, md: 16, lg: 18, xl: 22, xxl: 28, display: 34 } as const;

export const fontWeights = { regular: '400', medium: '500', semibold: '600', bold: '700' } as const;

export const typography = {
  display: { fontSize: fontSizes.display, fontWeight: fontWeights.bold, lineHeight: 40 },
  h1: { fontSize: fontSizes.xxl, fontWeight: fontWeights.bold, lineHeight: 34 },
  h2: { fontSize: fontSizes.xl, fontWeight: fontWeights.semibold, lineHeight: 28 },
  h3: { fontSize: fontSizes.lg, fontWeight: fontWeights.semibold, lineHeight: 24 },
  body: { fontSize: fontSizes.md, fontWeight: fontWeights.regular, lineHeight: 22 },
  bodyStrong: { fontSize: fontSizes.md, fontWeight: fontWeights.semibold, lineHeight: 22 },
  caption: { fontSize: fontSizes.sm, fontWeight: fontWeights.regular, lineHeight: 18 },
  small: { fontSize: fontSizes.xs, fontWeight: fontWeights.medium, lineHeight: 16 },
} as const;

export type TypographyVariant = keyof typeof typography;

/** Minimum touch target size (WCAG 2.5.5 / platform HIG). */
export const minTouchTarget = 44;
