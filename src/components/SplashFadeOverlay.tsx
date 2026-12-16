import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Sparkles } from 'lucide-react-native';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

export interface SplashFadeOverlayProps {
  ready: boolean;
}

export function SplashFadeOverlay({ ready }: SplashFadeOverlayProps) {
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

    opacity.value = withTiming(0, { duration: 420 }, (finished) => {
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
    <Animated.View pointerEvents="none" style={[styles.overlay, animatedStyle]}>
      <LinearGradient
        colors={['#7C5CFF', '#22D3EE']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.logoTile}
      >
        <Sparkles size={34} color="#F5F7FF" strokeWidth={1.75} />
      </LinearGradient>
      <Text style={styles.wordmark}>Lumen</Text>
      <View style={styles.taglinePill}>
        <Text style={styles.tagline}>Zero-effort finance</Text>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: '#0B0820',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 999,
    gap: 14,
  },
  logoTile: {
    width: 76,
    height: 76,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#7C5CFF',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.45,
    shadowRadius: 20,
    elevation: 12,
  },
  wordmark: {
    color: '#F5F7FF',
    fontSize: 36,
    fontWeight: '700',
    letterSpacing: -0.5,
  },
  taglinePill: {
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderColor: 'rgba(255,255,255,0.10)',
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  tagline: {
    color: '#A7AEDB',
    fontSize: 13,
  },
});
