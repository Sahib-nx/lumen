import { useEffect } from 'react';
import { StyleSheet, TextInput, type StyleProp, type TextStyle } from 'react-native';
import Animated, {
  Easing,
  useAnimatedProps,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { formatGroupedNumber } from '@/lib/utils/formatters';
import { useTheme } from '@/theme';

export { formatGroupedNumber };

const AnimatedTextInput = Animated.createAnimatedComponent(TextInput);

export interface AnimatedNumberProps {
  value: number;
  prefix?: string;
  suffix?: string;
  decimals?: number;
  durationMs?: number;
  style?: StyleProp<TextStyle>;
}

export function AnimatedNumber({
  value,
  prefix = '₹',
  suffix = '',
  decimals = 0,
  durationMs = 650,
  style,
}: AnimatedNumberProps) {
  const { theme } = useTheme();
  const reducedMotion = useReducedMotion();
  const animatedValue = useSharedValue(reducedMotion ? value : 0);

  useEffect(() => {
    if (reducedMotion) {
      animatedValue.value = value;
      return;
    }
    animatedValue.value = withTiming(value, {
      duration: durationMs,
      easing: Easing.out(Easing.cubic),
    });
  }, [animatedValue, durationMs, reducedMotion, value]);

  const animatedProps = useAnimatedProps(() => {
    const formatted = `${prefix}${formatGroupedNumber(animatedValue.value, decimals)}${suffix}`;
    return {
      text: formatted,
      defaultValue: formatted,
    };
  });

  const initialFormatted = `${prefix}${formatGroupedNumber(value, decimals)}${suffix}`;

  return (
    <AnimatedTextInput
      animatedProps={animatedProps}
      defaultValue={initialFormatted}
      editable={false}
      style={[
        styles.text,
        {
          color: theme.colors.textPrimary,
          fontFamily: theme.fontFamilies.displayBold,
        },
        style,
      ]}
      underlineColorAndroid="transparent"
    />
  );
}

const styles = StyleSheet.create({
  text: {
    fontSize: 40,
    letterSpacing: -0.5,
    fontVariant: ['tabular-nums'],
    padding: 0,
    margin: 0,
  },
});
