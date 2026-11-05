import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '@oyoo/theme';
import { AppText, Button, Logo, Screen, useT } from '@oyoo/ui';
import { useAppState } from '@/state/app';

// Titles and texts are the welcome.<n>.title / welcome.<n>.body translation keys.
const SLIDES = [
  { key: 1, icon: 'restaurant-outline' as const },
  { key: 2, icon: 'bag-check-outline' as const },
  { key: 3, icon: 'bicycle-outline' as const },
];

/** First-launch onboarding. Rendered by the root layout before the navigator, not as a route. */
export function Welcome() {
  const { completeOnboarding } = useAppState();
  const t = useT();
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
          {t(`welcome.${slide.key}.title`)}
        </AppText>
        <AppText muted center>
          {t(`welcome.${slide.key}.body`)}
        </AppText>
      </View>
      <View
        style={styles.dots}
        accessibilityLabel={t('welcome.step', { n: index + 1, total: SLIDES.length })}
      >
        {SLIDES.map((s, i) => (
          <View key={s.key} style={[styles.dot, i === index && styles.dotActive]} />
        ))}
      </View>
      <Button
        title={last ? t('welcome.start') : t('welcome.next')}
        onPress={() => (last ? completeOnboarding() : setIndex(index + 1))}
      />
      {!last ? (
        <Button title={t('welcome.skip')} variant="ghost" onPress={completeOnboarding} />
      ) : null}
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
