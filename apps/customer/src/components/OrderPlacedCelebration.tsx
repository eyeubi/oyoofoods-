import { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { funPalette, palette, theme } from '@oyoo/theme';
import { AppText, useT } from '@oyoo/ui';

const native = Platform.OS !== 'web';
const SHOW_MS = 2600;
// Confetti pieces fly out in a circle from behind the tick.
const PIECES = Array.from({ length: 14 }, (_, i) => {
  const angle = (i / 14) * Math.PI * 2;
  const distance = 110 + (i % 3) * 22;
  return {
    x: Math.cos(angle) * distance,
    y: Math.sin(angle) * distance,
    color: [palette.brand, funPalette.star, funPalette.fresh, funPalette.gradients[3][1]][i % 4]!,
    size: 8 + (i % 3) * 3,
    round: i % 2 === 0,
  };
});

/**
 * Shown for a moment right after an order is placed: a tick that pops in, rings that spread out
 * and a burst of confetti. It fades away by itself; tapping closes it sooner.
 */
export function OrderPlacedCelebration({ onDone }: { onDone?: () => void }) {
  const t = useT();
  const [visible, setVisible] = useState(true);
  const fade = useRef(new Animated.Value(0)).current;
  const pop = useRef(new Animated.Value(0)).current;
  const burst = useRef(new Animated.Value(0)).current;
  const ring = useRef(new Animated.Value(0)).current;
  const closeRef = useRef<() => void>(() => {});

  useEffect(() => {
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      Animated.timing(fade, { toValue: 0, duration: 260, useNativeDriver: native }).start(() => {
        setVisible(false);
        onDone?.();
      });
    };
    const anim = Animated.parallel([
      Animated.timing(fade, { toValue: 1, duration: 180, useNativeDriver: native }),
      Animated.spring(pop, { toValue: 1, friction: 5, tension: 90, useNativeDriver: native }),
      Animated.timing(burst, {
        toValue: 1,
        duration: 900,
        delay: 120,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: native,
      }),
      Animated.loop(
        Animated.timing(ring, {
          toValue: 1,
          duration: 1300,
          easing: Easing.out(Easing.quad),
          useNativeDriver: native,
        }),
      ),
    ]);
    anim.start();
    void AccessibilityInfo.announceForAccessibility?.(t('placed.title'));
    const timer = setTimeout(close, SHOW_MS);
    closeRef.current = close;
    return () => {
      clearTimeout(timer);
      anim.stop();
    };
    // Runs once when the order screen opens after checkout.
  }, []);

  if (!visible) return null;

  return (
    <Animated.View style={[styles.backdrop, { opacity: fade }]} pointerEvents="box-none">
      <Pressable
        style={styles.fill}
        onPress={() => closeRef.current()}
        accessibilityRole="button"
        accessibilityLabel={t('placed.title')}
      >
        <View style={styles.center}>
          {[0, 1].map((k) => (
            <Animated.View
              key={k}
              style={[
                styles.ring,
                {
                  opacity: ring.interpolate({ inputRange: [0, 1], outputRange: [0.45, 0] }),
                  transform: [
                    {
                      scale: ring.interpolate({
                        inputRange: [0, 1],
                        outputRange: k ? [1, 2.1] : [1, 1.6],
                      }),
                    },
                  ],
                },
              ]}
            />
          ))}
          {PIECES.map((p, i) => (
            <Animated.View
              key={i}
              style={[
                styles.piece,
                {
                  width: p.size,
                  height: p.round ? p.size : p.size * 1.8,
                  borderRadius: p.round ? p.size / 2 : 2,
                  backgroundColor: p.color,
                  opacity: burst.interpolate({ inputRange: [0, 0.7, 1], outputRange: [0, 1, 0] }),
                  transform: [
                    {
                      translateX: burst.interpolate({ inputRange: [0, 1], outputRange: [0, p.x] }),
                    },
                    {
                      translateY: burst.interpolate({ inputRange: [0, 1], outputRange: [0, p.y] }),
                    },
                    {
                      rotate: burst.interpolate({
                        inputRange: [0, 1],
                        outputRange: ['0deg', `${(i % 2 ? 1 : -1) * 220}deg`],
                      }),
                    },
                  ],
                },
              ]}
            />
          ))}
          <Animated.View
            style={[
              styles.tick,
              {
                transform: [
                  { scale: pop },
                  {
                    rotate: pop.interpolate({
                      inputRange: [0, 1],
                      outputRange: ['-30deg', '0deg'],
                    }),
                  },
                ],
              },
            ]}
          >
            <Ionicons name="checkmark" size={64} color={palette.white} />
          </Animated.View>
        </View>
        <Animated.View
          style={{
            alignItems: 'center',
            gap: theme.spacing.xs,
            opacity: pop,
            transform: [
              { translateY: pop.interpolate({ inputRange: [0, 1], outputRange: [24, 0] }) },
            ],
          }}
        >
          <AppText variant="h1" style={{ textAlign: 'center' }}>
            {t('placed.title')}
          </AppText>
          <AppText muted style={{ textAlign: 'center' }}>
            {t('placed.body')}
          </AppText>
        </Animated.View>
      </Pressable>
    </Animated.View>
  );
}

const TICK = 120;

const styles = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(255,255,255,0.96)',
    zIndex: 10,
    elevation: 10,
  },
  fill: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.xxl,
    padding: theme.spacing.xl,
  },
  center: { width: TICK, height: TICK, alignItems: 'center', justifyContent: 'center' },
  ring: {
    position: 'absolute',
    width: TICK,
    height: TICK,
    borderRadius: TICK / 2,
    backgroundColor: palette.brand,
  },
  piece: { position: 'absolute' },
  tick: {
    width: TICK,
    height: TICK,
    borderRadius: TICK / 2,
    backgroundColor: palette.brand,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: palette.brand,
    shadowOpacity: 0.4,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
});
