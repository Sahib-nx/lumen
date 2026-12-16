import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import { useTheme } from '@/theme';

function Dot({ index, color, reduced }: { index: number; color: string; reduced: boolean }) {
  const opacity = useSharedValue(0.35);

  useEffect(() => {
    if (reduced) {
      cancelAnimation(opacity);
      opacity.set(0.75);
      return;
    }
    opacity.set(
      withDelay(
        index * 150,
        withRepeat(
          withSequence(withTiming(1, { duration: 360 }), withTiming(0.3, { duration: 360 })),
          -1
        )
      )
    );
  }, [index, opacity, reduced]);

  const style = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ scale: 0.8 + opacity.value * 0.25 }],
  }));

  return <Animated.View style={[styles.dot, { backgroundColor: color }, style]} />;
}

export function TypingDots() {
  const { theme } = useTheme();
  const reducedMotion = useReducedMotion();

  return (
    <View style={styles.row}>
      {[0, 1, 2].map((index) => (
        <Dot key={index} color={theme.colors.aiYellow} index={index} reduced={reducedMotion} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 22 },
  dot: { width: 7, height: 7, borderRadius: 99 },
});
