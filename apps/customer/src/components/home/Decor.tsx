import { useEffect, useId, useRef, type ReactNode } from 'react';
import { Animated, Platform, StyleSheet, View, type ViewStyle } from 'react-native';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';

/** A diagonal two-colour gradient filling its parent (drawn with SVG, no extra native module). */
export function Gradient({
  colors,
  style,
}: {
  colors: readonly [string, string];
  style?: ViewStyle;
}) {
  const id = `g${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  return (
    <View style={[StyleSheet.absoluteFill, style]} pointerEvents="none">
      <Svg width="100%" height="100%" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={colors[0]} />
            <Stop offset="1" stopColor={colors[1]} />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${id})`} />
      </Svg>
    </View>
  );
}

/** Karakoram-style peaks with snow caps, stretched along the bottom of their parent. */
export function Mountains({
  height = 70,
  color = '#FFFFFF',
  opacity = 0.18,
}: {
  height?: number;
  color?: string;
  opacity?: number;
}) {
  return (
    <View style={[styles.mountains, { height }]} pointerEvents="none">
      <Svg width="100%" height="100%" viewBox="0 0 400 70" preserveAspectRatio="none">
        <Path
          d="M0 70 L0 44 L38 18 L62 34 L104 6 L138 30 L170 20 L214 46 L250 12 L292 38 L326 22 L364 40 L400 26 L400 70 Z"
          fill={color}
          opacity={opacity}
        />
        <Path
          d="M0 70 L0 56 L46 38 L86 52 L130 30 L176 54 L222 36 L268 56 L318 34 L360 52 L400 42 L400 70 Z"
          fill={color}
          opacity={opacity * 1.6}
        />
        <Path
          d="M104 6 L96 12 L104 10 L112 13 Z M250 12 L242 19 L251 16 L258 18 Z"
          fill={color}
          opacity={0.7}
        />
      </Svg>
    </View>
  );
}

/** Content that pops in (slight scale and rise) when it first appears, e.g. while scrolling. */
export function PopIn({
  children,
  delay = 0,
  style,
}: {
  children: ReactNode;
  delay?: number;
  style?: ViewStyle;
}) {
  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.spring(progress, {
      toValue: 1,
      delay,
      friction: 6,
      tension: 70,
      useNativeDriver: Platform.OS !== 'web',
    }).start();
  }, [progress, delay]);
  return (
    <Animated.View
      style={[
        style,
        {
          opacity: progress.interpolate({
            inputRange: [0, 1],
            outputRange: [0, 1],
            extrapolate: 'clamp',
          }),
          transform: [
            { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] }) },
            { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [18, 0] }) },
          ],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  mountains: { position: 'absolute', left: 0, right: 0, bottom: 0 },
});
