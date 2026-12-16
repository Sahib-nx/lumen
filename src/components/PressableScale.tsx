import { useCallback, type ReactNode } from 'react';
import {
  Pressable,
  StyleSheet,
  type GestureResponderEvent,
  type Insets,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';

import { hapticLight, hapticSelection } from '@/lib/haptics';

const SPRING_CONFIG = {
  damping: 18,
  stiffness: 360,
  mass: 0.7,
};

const DEFAULT_HIT_SLOP: Insets = { top: 6, bottom: 6, left: 6, right: 6 };

export interface PressableScaleProps extends Omit<PressableProps, 'style'> {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  containerStyle?: StyleProp<ViewStyle>;
  haptic?: 'light' | 'selection' | 'none';
  scaleTo?: number;
  enforceMinTouchTarget?: boolean;
}

export function PressableScale({
  children,
  style,
  containerStyle,
  haptic = 'light',
  scaleTo = 0.96,
  enforceMinTouchTarget = true,
  disabled,
  onPressIn,
  onPressOut,
  hitSlop,
  ...rest
}: PressableScaleProps) {
  const reducedMotion = useReducedMotion();
  const scale = useSharedValue(1);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const handlePressIn = useCallback(
    (event: GestureResponderEvent) => {
      if (!disabled) {
        if (!reducedMotion) {
          scale.set(withSpring(scaleTo, SPRING_CONFIG));
        }
        if (haptic === 'light') {
          void hapticLight();
        } else if (haptic === 'selection') {
          void hapticSelection();
        }
      }
      onPressIn?.(event);
    },
    [disabled, haptic, onPressIn, reducedMotion, scale, scaleTo]
  );

  const handlePressOut = useCallback(
    (event: GestureResponderEvent) => {
      if (!reducedMotion) {
        scale.set(withSpring(1, SPRING_CONFIG));
      }
      onPressOut?.(event);
    },
    [onPressOut, reducedMotion, scale]
  );

  return (
    <Animated.View style={[styles.container, containerStyle, animatedStyle]}>
      <Pressable
        disabled={disabled}
        hitSlop={hitSlop ?? DEFAULT_HIT_SLOP}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        style={[
          enforceMinTouchTarget ? styles.minTarget : undefined,
          disabled ? styles.disabled : undefined,
          style,
        ]}
        {...rest}
      >
        {children}
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexShrink: 1,
    maxWidth: '100%',
    minWidth: 0,
  },
  minTarget: {
    minHeight: 48,
    minWidth: 48,
  },
  disabled: {
    opacity: 0.5,
  },
});
