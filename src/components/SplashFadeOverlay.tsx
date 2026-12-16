import { useEffect, useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { useTheme } from '@/theme';
import { LumenMark } from './LumenLogo';

export interface SplashFadeOverlayProps {
  ready: boolean;
}

export function SplashFadeOverlay({ ready }: SplashFadeOverlayProps) {
  const { theme } = useTheme();
  const reducedMotion = useReducedMotion();
  const [visible, setVisible] = useState(true);
  const opacity = useSharedValue(1);

  useEffect(() => {
    if (!ready || !visible) {
      return undefined;
    }

    if (reducedMotion) {
      const timer = setTimeout(() => setVisible(false), 0);
      return () => clearTimeout(timer);
    }

    opacity.value = withTiming(0, { duration: 280 }, (finished) => {
      if (finished) {
        runOnJS(setVisible)(false);
      }
    });
    return undefined;
  }, [opacity, ready, reducedMotion, visible]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
  }));

  if (!visible) {
    return null;
  }

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        StyleSheet.absoluteFill,
        styles.overlay,
        { backgroundColor: theme.colors.bg },
        animatedStyle,
      ]}
    >
      <LumenMark size={76} withTile />
      <Text
        style={[
          styles.wordmark,
          { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiBold },
        ]}
      >
        Lumen
      </Text>
      <Text
        style={[
          styles.tagline,
          { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiMedium },
        ]}
      >
        Personal finance, clarified
      </Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 999,
    gap: 12,
  },
  wordmark: {
    fontSize: 30,
    letterSpacing: -0.7,
    marginTop: 4,
  },
  tagline: {
    fontSize: 13,
  },
});
