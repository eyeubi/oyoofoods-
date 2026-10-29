import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '@oyoo/theme';
import { AppText, Button, Logo, Screen } from '@oyoo/ui';
import { useAppState } from '@/state/app';

const SLIDES = [
  {
    icon: 'restaurant-outline' as const,
    title: 'Your favourite restaurants',
    body: 'Browse local kitchens, see what is open now, and explore full menus with prices up front.',
  },
  {
    icon: 'bag-check-outline' as const,
    title: 'Order in a few taps',
    body: 'Customise your meal, choose your address and pay cash on delivery.',
  },
  {
    icon: 'bicycle-outline' as const,
    title: 'Track every step',
    body: 'Follow your order from the kitchen to your door, with a delivery code for a safe hand-off.',
  },
];

/** First-launch onboarding. Rendered by the root layout before the navigator, not as a route. */
export function Welcome() {
  const { completeOnboarding } = useAppState();
  const [index, setIndex] = useState(0);
  const slide = SLIDES[index]!;
  const last = index === SLIDES.length - 1;

  return (
    <Screen>
      <Logo size={64} />
      <View style={styles.slide} accessibilityLiveRegion="polite">
        <View style={styles.iconCircle}>
          <Ionicons
            name={slide.icon}
            size={56}
            color={theme.colors.primary}
            accessibilityElementsHidden
          />
        </View>
        <AppText variant="h1" center>
          {slide.title}
        </AppText>
        <AppText muted center>
          {slide.body}
        </AppText>
      </View>
      <View style={styles.dots} accessibilityLabel={`Step ${index + 1} of ${SLIDES.length}`}>
        {SLIDES.map((s, i) => (
          <View key={s.title} style={[styles.dot, i === index && styles.dotActive]} />
        ))}
      </View>
      <Button
        title={last ? 'Get started' : 'Next'}
        onPress={() => (last ? completeOnboarding() : setIndex(index + 1))}
      />
      {!last ? <Button title="Skip" variant="ghost" onPress={completeOnboarding} /> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  slide: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: theme.spacing.lg },
  iconCircle: {
    width: 120,
    height: 120,
    borderRadius: 60,
    backgroundColor: theme.colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: theme.spacing.sm },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: theme.colors.border },
  dotActive: { width: 24, backgroundColor: theme.colors.primary },
});
