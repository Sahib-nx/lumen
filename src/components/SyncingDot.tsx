import { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import { useTheme } from '@/theme';

export interface SyncingDotProps {
  visible: boolean;
  label?: string;
}

export function SyncingDot({ visible, label = 'Syncing' }: SyncingDotProps) {
  const { theme } = useTheme();
  const reducedMotion = useReducedMotion();
  const opacity = useSharedValue(1);

  useEffect(() => {
    if (!visible || reducedMotion) {
      opacity.set(1);
      return;
    }
    opacity.set(
      withRepeat(
        withSequence(withTiming(0.35, { duration: 600 }), withTiming(1, { duration: 600 })),
        -1,
        false
      )
    );
  }, [opacity, reducedMotion, visible]);

  const dotStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
  }));

  if (!visible) {
    return null;
  }

  return (
    <View style={[styles.pill, { backgroundColor: theme.colors.surfaceSecondary, borderColor: theme.colors.border }]}>
      <Animated.View style={[styles.dot, dotStyle, { backgroundColor: theme.colors.primary }]} />
      <Text style={[styles.label, { color: theme.colors.primary, fontFamily: theme.fontFamilies.uiMedium }]}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 999,
  },
  label: {
    fontSize: 11,
  },
});
