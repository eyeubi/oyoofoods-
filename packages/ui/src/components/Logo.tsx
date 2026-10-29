import { View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import { BRAND_NAME, palette, theme } from '@oyoo/theme';
import { AppText } from './AppText';

/**
 * Oyoo Foods mark: a steaming bowl whose rim forms a smile, on a brand-red tile.
 * Original artwork; the same geometry is used in assets/brand/oyoo-mark.svg.
 */
export function LogoMark({ size = 64 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 512 512" accessibilityLabel={`${BRAND_NAME} logo`}>
      <Rect width="512" height="512" rx="112" fill={palette.brand} />
      <Path
        d="M206 108c-22 26 22 44 0 70M256 96c-22 30 22 50 0 82M306 108c-22 26 22 44 0 70"
        stroke={palette.white}
        strokeWidth="22"
        strokeLinecap="round"
        fill="none"
      />
      <Path d="M104 236h304c0 92-68 164-152 164S104 328 104 236z" fill={palette.white} />
      <Path
        d="M178 288c22 30 50 44 78 44s56-14 78-44"
        stroke={palette.brand}
        strokeWidth="20"
        strokeLinecap="round"
        fill="none"
      />
      <Rect x="196" y="404" width="120" height="22" rx="11" fill={palette.white} />
    </Svg>
  );
}

export function Logo({ size = 56, subtitle }: { size?: number; subtitle?: string }) {
  return (
    <View style={{ alignItems: 'center', gap: theme.spacing.sm }}>
      <LogoMark size={size} />
      <AppText variant="h2" accessibilityRole="header">
        {BRAND_NAME}
      </AppText>
      {subtitle ? <AppText muted>{subtitle}</AppText> : null}
    </View>
  );
}
