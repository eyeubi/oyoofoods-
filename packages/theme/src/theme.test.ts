import { describe, expect, it } from 'vitest';
import { contrastRatio, lightColors, palette, theme } from './index';

describe('theme', () => {
  it('uses #FF322E as the primary brand color', () => {
    expect(palette.brand).toBe('#FF322E');
    expect(theme.colors.primary).toBe('#FF322E');
  });

  it('body text meets WCAG AA (4.5:1) on background and surface', () => {
    expect(contrastRatio(lightColors.text, lightColors.background)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(lightColors.text, lightColors.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(lightColors.textMuted, lightColors.surface)).toBeGreaterThanOrEqual(4.5);
  });

  it('semantic colors meet WCAG AA as text on white and on their soft backgrounds', () => {
    for (const [fg, bg] of [
      [lightColors.success, lightColors.successSoft],
      [lightColors.warning, lightColors.warningSoft],
      [lightColors.error, lightColors.errorSoft],
      [lightColors.info, lightColors.infoSoft],
    ] as const) {
      expect(contrastRatio(fg, '#FFFFFF')).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('white on the brand color meets WCAG AA for large/bold text (3:1)', () => {
    // #FF322E on white is ~3.6:1: acceptable for buttons with bold >= 14pt labels, not for body text.
    expect(contrastRatio(lightColors.onPrimary, lightColors.primary)).toBeGreaterThanOrEqual(3);
  });
});
