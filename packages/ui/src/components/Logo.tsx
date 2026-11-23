import { View } from 'react-native';
import Svg, { Circle, G, Path } from 'react-native-svg';
import { BRAND_NAME, palette, theme } from '@oyoo/theme';
import { AppText } from './AppText';
import { LOGO_SCOOTER, LOGO_SCOOTER_TRANSFORM, LOGO_VIEWBOX, LOGO_WORDS } from './logoArt';

/** The official Oyoo Food logo: "OYOO FOOD" over a delivery scooter on an orange disc. */
export function LogoMark({ size = 64 }: { size?: number }) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox={LOGO_VIEWBOX}
      accessibilityLabel={`${BRAND_NAME} logo`}
    >
      <Circle cx="500" cy="500" r="490" fill={palette.brand} />
      <Path d={LOGO_WORDS} fill={palette.white} />
      <G transform={LOGO_SCOOTER_TRANSFORM}>
        {LOGO_SCOOTER.map(([tone, d], i) => (
          <Path key={i} d={d} fill={tone === 'fg' ? palette.white : palette.brand} />
        ))}
      </G>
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
