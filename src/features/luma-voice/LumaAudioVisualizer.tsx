import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

import type { LumaVisualState } from './lumaVoiceSessionManager';

export const LUMA_VOICE_COLORS = {
  bg: '#060A09',
  pine: '#0F5C55',
  pineDeep: '#0B3F3A',
  teal: '#6FC2B5',
  mist: '#EAF2F0',
  yellow: '#FFD166',
  coral: '#B93A34',
} as const;

export interface LumaAudioVisualizerProps {
  visualState: LumaVisualState;
  muted: boolean;
  /** Live incoming microphone RMS normalized [0..1] written directly off the React render path. */
  inputLevel: SharedValue<number>;
  /** Live outgoing 24kHz PCM playback RMS normalized [0..1] written directly off the React render path. */
  outputLevel: SharedValue<number>;
}

const BAR_WEIGHTS = [0.55, 0.85, 1.15, 0.85, 0.55] as const;

function ReactiveBar({
  weight,
  inputLevel,
  outputLevel,
  isUserSpeaking,
  isLumaSpeaking,
  isThinking,
  isError,
  muted,
  breath,
}: {
  weight: number;
  inputLevel: SharedValue<number>;
  outputLevel: SharedValue<number>;
  isUserSpeaking: boolean;
  isLumaSpeaking: boolean;
  isThinking: boolean;
  isError: boolean;
  muted: boolean;
  breath: SharedValue<number>;
}) {
  const animatedStyle = useAnimatedStyle(() => {
    let target = 0.14;
    if (isError) {
      target = 0.1;
    } else if (muted && !isLumaSpeaking) {
      target = 0.08;
    } else if (isLumaSpeaking) {
      target = 0.18 + outputLevel.value * 0.82 * weight;
    } else if (isUserSpeaking) {
      target = 0.18 + inputLevel.value * 0.82 * weight;
    } else if (isThinking) {
      target = 0.24 + breath.value * 0.28 * weight;
    } else {
      target = 0.14 + Math.max(inputLevel.value * 0.55, breath.value * 0.16) * weight;
    }
    const clamped = Math.max(0.08, Math.min(1, target));
    return {
      height: Math.round(10 + clamped * 44),
      opacity: isError ? 0.55 : muted && !isLumaSpeaking ? 0.45 : 0.78 + clamped * 0.22,
    };
  }, [isError, isLumaSpeaking, isThinking, isUserSpeaking, muted, weight]);

  return (
    <Animated.View
      style={[
        styles.bar,
        {
          backgroundColor: isError
            ? LUMA_VOICE_COLORS.coral
            : isThinking
              ? LUMA_VOICE_COLORS.yellow
              : isLumaSpeaking
                ? LUMA_VOICE_COLORS.mist
                : LUMA_VOICE_COLORS.teal,
        },
        animatedStyle,
      ]}
    />
  );
}

/**
 * UI-thread audio-reactive orb using Pine, Teal, and Luma Yellow tokens on deep black.
 * Never triggers React re-renders per audio frame.
 */
export function LumaAudioVisualizer({
  visualState,
  muted,
  inputLevel,
  outputLevel,
}: LumaAudioVisualizerProps) {
  const reducedMotion = useReducedMotion();
  const breath = useSharedValue(0);
  const orbitDeg = useSharedValue(0);

  const isThinking = visualState === 'thinking' || visualState === 'connecting';
  const isError = visualState === 'error';
  const isLumaSpeaking = visualState === 'luma_speaking';
  const isUserSpeaking = visualState === 'user_speaking';
  const isInterrupted = visualState === 'interrupted';

  useEffect(() => {
    if (reducedMotion) {
      breath.value = 0;
      orbitDeg.value = 0;
      return;
    }
    if (visualState === 'idle') {
      // Soft heartbeat double pulse
      breath.value = withRepeat(
        withSequence(
          withTiming(0.8, { duration: 220, easing: Easing.out(Easing.quad) }),
          withTiming(0.2, { duration: 180, easing: Easing.in(Easing.quad) }),
          withTiming(0.55, { duration: 200, easing: Easing.out(Easing.quad) }),
          withTiming(0, { duration: 900, easing: Easing.inOut(Easing.quad) })
        ),
        -1,
        false
      );
    } else if (isThinking) {
      breath.value = withRepeat(
        withTiming(1, { duration: 900, easing: Easing.inOut(Easing.sin) }),
        -1,
        true
      );
      orbitDeg.value = 0;
      orbitDeg.value = withRepeat(
        withTiming(360, { duration: 2400, easing: Easing.linear }),
        -1,
        false
      );
    } else if (isInterrupted) {
      breath.value = withSequence(
        withTiming(0.9, { duration: 120, easing: Easing.out(Easing.quad) }),
        withTiming(0.15, { duration: 220, easing: Easing.inOut(Easing.quad) })
      );
    } else {
      breath.value = withRepeat(
        withTiming(1, { duration: 1800, easing: Easing.inOut(Easing.sin) }),
        -1,
        true
      );
    }
  }, [breath, isInterrupted, isThinking, orbitDeg, reducedMotion, visualState]);

  const outerRingStyle = useAnimatedStyle(() => {
    const activeAmp = isLumaSpeaking
      ? outputLevel.value
      : isUserSpeaking
        ? inputLevel.value
        : muted
          ? 0
          : inputLevel.value * 0.45;
    const scale = isError
      ? 1
      : 1 + breath.value * 0.08 + activeAmp * 0.42;
    const opacity = isError
      ? 0.42
      : 0.22 + breath.value * 0.14 + activeAmp * 0.45;
    return {
      transform: [{ scale }],
      opacity: Math.min(0.85, opacity),
    };
  }, [isError, isLumaSpeaking, isUserSpeaking, muted]);

  const midRingStyle = useAnimatedStyle(() => {
    const activeAmp = isLumaSpeaking
      ? outputLevel.value
      : isUserSpeaking
        ? inputLevel.value
        : muted
          ? 0
          : inputLevel.value * 0.35;
    const scale = isError ? 1 : 1 + breath.value * 0.05 + activeAmp * 0.26;
    const opacity = isError ? 0.5 : 0.32 + activeAmp * 0.42;
    return {
      transform: [{ scale }],
      opacity: Math.min(0.9, opacity),
    };
  }, [isError, isLumaSpeaking, isUserSpeaking, muted]);

  const coreStyle = useAnimatedStyle(() => {
    const activeAmp = isLumaSpeaking
      ? outputLevel.value
      : isUserSpeaking
        ? inputLevel.value
        : 0;
    const scale = isError ? 0.96 : 1 + breath.value * 0.04 + activeAmp * 0.14;
    return {
      transform: [{ scale }],
    };
  }, [isError, isLumaSpeaking, isUserSpeaking]);

  const orbitStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${orbitDeg.value}deg` }],
    opacity: isThinking ? 1 : 0,
  }), [isThinking]);

  const ringColor = isError
    ? LUMA_VOICE_COLORS.coral
    : isThinking
      ? LUMA_VOICE_COLORS.yellow
      : LUMA_VOICE_COLORS.teal;

  return (
    <View
      accessibilityLabel={`Luma visual state: ${visualState}`}
      accessible
      style={styles.stage}
    >
      <Animated.View
        style={[
          styles.outerRing,
          { borderColor: ringColor, backgroundColor: 'rgba(15, 92, 85, 0.14)' },
          outerRingStyle,
        ]}
      />
      <Animated.View
        style={[
          styles.midRing,
          { borderColor: ringColor, backgroundColor: 'rgba(111, 194, 181, 0.10)' },
          midRingStyle,
        ]}
      />

      <Animated.View style={[styles.orbitWrap, orbitStyle]}>
        <View style={[styles.orbitDot, { backgroundColor: LUMA_VOICE_COLORS.yellow }]} />
      </Animated.View>

      <Animated.View
        style={[
          styles.core,
          {
            backgroundColor: isError ? 'rgba(185, 58, 52, 0.20)' : LUMA_VOICE_COLORS.pineDeep,
            borderColor: isError
              ? LUMA_VOICE_COLORS.coral
              : isLumaSpeaking
                ? LUMA_VOICE_COLORS.teal
                : isThinking
                  ? LUMA_VOICE_COLORS.yellow
                  : LUMA_VOICE_COLORS.pine,
          },
          coreStyle,
        ]}
      >
        <View style={styles.barsRow}>
          {BAR_WEIGHTS.map((weight, idx) => (
            <ReactiveBar
              key={idx}
              breath={breath}
              inputLevel={inputLevel}
              isError={isError}
              isLumaSpeaking={isLumaSpeaking}
              isThinking={isThinking}
              isUserSpeaking={isUserSpeaking}
              muted={muted}
              outputLevel={outputLevel}
              weight={weight}
            />
          ))}
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  stage: {
    width: 280,
    height: 280,
    alignItems: 'center',
    justifyContent: 'center',
  },
  outerRing: {
    position: 'absolute',
    width: 236,
    height: 236,
    borderRadius: 118,
    borderWidth: 1.5,
  },
  midRing: {
    position: 'absolute',
    width: 184,
    height: 184,
    borderRadius: 92,
    borderWidth: 1.5,
  },
  orbitWrap: {
    position: 'absolute',
    width: 204,
    height: 204,
    alignItems: 'center',
    justifyContent: 'flex-start',
  },
  orbitDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    marginTop: -5,
  },
  core: {
    width: 132,
    height: 132,
    borderRadius: 66,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  barsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 60,
  },
  bar: {
    width: 6,
    borderRadius: 3,
    minHeight: 10,
  },
});
