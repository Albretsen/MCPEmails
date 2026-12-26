import { useEffect } from 'react';
import { Pressable, StyleSheet, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useReducedMotion } from './Motion';

export const space = { 2: 2, 4: 4, 8: 8, 12: 12, 16: 16, 20: 20, 24: 24, 32: 32, 48: 48 } as const;

/** A control that can't be used now. */
export const dimmed = { opacity: .45 } as const;

/** For what has to stay small, like a title in a bar: with the largest text sizes iOS shows it large while a finger rests on it. */
export const holdToRead = (title: string) => ({ accessibilityShowsLargeContentViewer: true, accessibilityLargeContentTitle: title });

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);
type Props = Omit<PressableProps, 'style'> & { style?: StyleProp<ViewStyle> };

// Native Pressable owns hit testing, cancellation and activation. Feedback runs
// independently and never defers onPress, even on a very fast tap.
export function Touch({ style, disabled, onPressIn, onPressOut, ...props }: Props) {
  const depth = useSharedValue(0);
  const reduced = useReducedMotion();
  // Keep opacity and scale on the same animated view through a busy-state
  // change. Pressable can become disabled before it delivers press-out.
  const restingOpacity = disabled ? StyleSheet.flatten(style)?.opacity ?? 1 : 1;
  const feedback = useAnimatedStyle(() => ({
    opacity: disabled ? restingOpacity : 1 - depth.value * .18,
    transform: [{ scale: reduced || disabled ? 1 : 1 - depth.value * .018 }],
  }));
  useEffect(() => {
    if (disabled) depth.value = 0;
  }, [depth, disabled]);
  return (
    <AnimatedPressable
      {...props}
      disabled={disabled}
      style={[style, feedback]}
      onPressIn={event => {
        depth.value = reduced ? 1 : withTiming(1, { duration: 80, easing: Easing.out(Easing.quad) });
        onPressIn?.(event);
      }}
      onPressOut={event => {
        depth.value = reduced ? 0 : withTiming(0, { duration: 160, easing: Easing.out(Easing.cubic) });
        onPressOut?.(event);
      }}
    />
  );
}
