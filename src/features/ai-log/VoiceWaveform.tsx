import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

import { useTheme } from '@/theme';

const BAR_COUNT = 16;
const BAR_WEIGHTS = [
  0.35, 0.55, 0.78, 0.92, 0.65, 1.0, 0.84, 0.6,
  0.72, 0.96, 0.68, 0.88, 0.54, 0.76, 0.48, 0.36,
];

interface WaveBarProps {
  index: number;
  level: SharedValue<number>;
  color: string;
}

function WaveBar({ index, level, color }: WaveBarProps) {
  const weight = BAR_WEIGHTS[index % BAR_WEIGHTS.length] ?? 0.5;
  const animStyle = useAnimatedStyle(() => {
    const dynamicHeight = 6 + Math.min(1, Math.max(0.08, level.value * weight)) * 22;
    return {
      height: dynamicHeight,
      opacity: 0.55 + Math.min(0.45, level.value * 0.45),
    };
  });

  return <Animated.View style={[styles.bar, { backgroundColor: color }, animStyle]} />;
}

export interface VoiceWaveformProps {
  active: boolean;
  volumeNormalized: number;
}

export function VoiceWaveform({ active, volumeNormalized }: VoiceWaveformProps) {
  const { theme } = useTheme();
  const reducedMotion = useReducedMotion();
  const level = useSharedValue(0.15);

  useEffect(() => {
    if (!active) {
      cancelAnimation(level);
      level.set(withTiming(0.12, { duration: 150 }));
      return;
    }

    const clamped = Math.min(1, Math.max(0.18, volumeNormalized));
    if (reducedMotion) {
      level.set(clamped);
      return;
    }

    level.set(withSpring(clamped, { damping: 14, stiffness: 220 }));
  }, [active, level, reducedMotion, volumeNormalized]);

  return (
    <View style={styles.row}>
      {Array.from({ length: BAR_COUNT }).map((_, index) => (
        <WaveBar
          key={index}
          color={index % 2 === 0 ? theme.colors.aiYellow : theme.colors.primary}
          index={index}
          level={level}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    height: 30,
  },
  bar: {
    width: 3,
    borderRadius: 99,
  },
});
