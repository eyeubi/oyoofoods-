import { useId, type ReactNode } from 'react';
import { Image, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { BRAND_NAME, palette, theme } from '@oyoo/theme';
import { AppText } from '../components/AppText';
import { LogoMark } from '../components/Logo';
import { FOOD_PHOTOS } from '../food';

/**
 * Sign-in, sign-up and password screens: a food photo under a brand-orange fade with the logo,
 * and the form on a white sheet that rises over it.
 */
export function AuthLayout({
  children,
  appLabel,
  photo = 1,
  compact = false,
}: {
  children: ReactNode;
  /** Shown under the brand name, e.g. "Rider" or "Restaurant partner". */
  appLabel?: string;
  /** Which background plate to show (index into FOOD_PHOTOS.plates). */
  photo?: number;
  /** A shorter header, for long forms such as sign-up. */
  compact?: boolean;
}) {
  const insets = useSafeAreaInsets();
  const gradientId = `auth-fade-${useId().replace(/:/g, '')}`;
  const heroHeight = (compact ? 210 : 300) + insets.top;
  return (
    <KeyboardAvoidingView
      style={styles.fill}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        style={styles.fill}
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
        bounces={false}
      >
        <View style={[styles.hero, { height: heroHeight }]}>
          <Svg style={StyleSheet.absoluteFill} width="100%" height="100%">
            <Defs>
              <LinearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
                <Stop offset="0" stopColor={palette.brand} stopOpacity="1" />
                <Stop offset="1" stopColor={palette.brandDark} stopOpacity="1" />
              </LinearGradient>
            </Defs>
            <Rect width="100%" height="100%" fill={`url(#${gradientId})`} />
          </Svg>
          {/* Plates of food at the edges, clear of the logo in the middle. */}
          {[
            { size: compact ? 150 : 190, style: { top: -40, right: -50 }, offset: 0 },
            { size: compact ? 100 : 130, style: { top: compact ? 30 : 60, left: -46 }, offset: 2 },
            {
              size: compact ? 90 : 120,
              style: { bottom: compact ? 10 : 24, right: -30 },
              offset: 4,
            },
          ].map((p) => (
            <Image
              key={p.offset}
              source={FOOD_PHOTOS.plates[(photo + p.offset) % FOOD_PHOTOS.plates.length]!}
              style={[
                styles.plate,
                { width: p.size, height: p.size, borderRadius: p.size / 2 },
                p.style,
              ]}
              accessibilityIgnoresInvertColors
            />
          ))}
          <View style={[styles.brand, { paddingTop: insets.top }]}>
            <View style={styles.markRing}>
              <LogoMark size={compact ? 52 : 68} />
            </View>
            <AppText
              variant={compact ? 'h2' : 'h1'}
              color={palette.white}
              accessibilityRole="header"
            >
              {BRAND_NAME}
            </AppText>
            {appLabel ? (
              <View style={styles.label}>
                <AppText variant="small" color={palette.white}>
                  {appLabel}
                </AppText>
              </View>
            ) : null}
          </View>
        </View>
        <View style={styles.sheet}>{children}</View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: theme.colors.surface },
  scroll: { flexGrow: 1 },
  hero: { width: '100%', overflow: 'hidden', backgroundColor: palette.brand },
  plate: {
    position: 'absolute',
    borderWidth: 5,
    borderColor: 'rgba(255,255,255,0.85)',
  },
  brand: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.sm,
    zIndex: 1,
  },
  markRing: {
    padding: 6,
    borderRadius: 28,
    backgroundColor: 'rgba(255,255,255,0.25)',
  },
  label: {
    paddingHorizontal: theme.spacing.md,
    paddingVertical: 4,
    borderRadius: theme.radii.pill,
    backgroundColor: 'rgba(0,0,0,0.25)',
  },
  sheet: {
    flexGrow: 1,
    marginTop: -28,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    backgroundColor: theme.colors.surface,
    padding: theme.spacing.xl,
    gap: theme.spacing.md,
  },
});
