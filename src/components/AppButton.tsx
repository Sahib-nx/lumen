import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { AlertCircle, Check } from 'lucide-react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import { hapticError, hapticSuccess } from '@/lib/haptics';
import { useTheme } from '@/theme';
import { PressableScale } from './PressableScale';

export type AppButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type AppButtonState = 'idle' | 'loading' | 'success' | 'error';

export interface AppButtonProps {
  label: string;
  onPress?: () => void | Promise<void>;
  variant?: AppButtonVariant;
  state?: AppButtonState;
  successLabel?: string;
  errorMessage?: string;
  onResetState?: () => void;
  disabled?: boolean;
  fullWidth?: boolean;
  icon?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}

export function AppButton({
  label,
  onPress,
  variant = 'primary',
  state = 'idle',
  successLabel = 'Done',
  errorMessage,
  onResetState,
  disabled = false,
  fullWidth = false,
  icon,
  style,
  accessibilityLabel,
}: AppButtonProps) {
  const { theme } = useTheme();
  const reducedMotion = useReducedMotion();
  const [lockedWidth, setLockedWidth] = useState<number | undefined>(undefined);
  const shakeX = useSharedValue(0);

  useEffect(() => {
    if (state === 'success') {
      void hapticSuccess();
      if (onResetState) {
        const timer = setTimeout(onResetState, 1200);
        return () => clearTimeout(timer);
      }
    }
    if (state === 'error') {
      void hapticError();
      if (!reducedMotion) {
        shakeX.value = withSequence(
          withTiming(-7, { duration: 55 }),
          withTiming(7, { duration: 55 }),
          withTiming(-5, { duration: 50 }),
          withTiming(5, { duration: 50 }),
          withTiming(0, { duration: 45 })
        );
      }
    }
    return undefined;
  }, [onResetState, reducedMotion, shakeX, state]);

  const shakeStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: shakeX.value }],
  }));

  const handleLayout = useCallback(
    (event: LayoutChangeEvent) => {
      if (state === 'idle' && !fullWidth) {
        const measured = Math.ceil(event.nativeEvent.layout.width);
        if (measured > 0 && measured !== lockedWidth) {
          setLockedWidth(measured);
        }
      }
    },
    [fullWidth, lockedWidth, state]
  );

  const isBusy = state === 'loading';
  const isDisabled = disabled || isBusy;
  const textColor =
    variant === 'primary' || variant === 'danger' ? '#F5F7FF' : theme.colors.textPrimary;

  const content = (
    <View style={styles.innerRow}>
      {state === 'loading' ? (
        <ActivityIndicator size="small" color={textColor} />
      ) : state === 'success' ? (
        <>
          <Check size={18} color={textColor} strokeWidth={1.75} />
          <Text style={[styles.label, { color: textColor, fontFamily: theme.fontFamilies.uiSemiBold }]}>
            {successLabel}
          </Text>
        </>
      ) : (
        <>
          {state === 'error' ? <AlertCircle size={18} color={textColor} strokeWidth={1.75} /> : icon}
          <Text style={[styles.label, { color: textColor, fontFamily: theme.fontFamilies.uiSemiBold }]}>
            {label}
          </Text>
        </>
      )}
    </View>
  );

  const containerStyle: StyleProp<ViewStyle> = [
    styles.base,
    {
      borderRadius: theme.radius.button,
      minWidth: fullWidth ? undefined : lockedWidth,
      width: fullWidth ? '100%' : undefined,
    },
    variant === 'primary' ? theme.shadows.primaryGlow : undefined,
    variant === 'secondary'
      ? {
          backgroundColor: theme.colors.glassElevated,
          borderWidth: 1,
          borderColor: theme.colors.glassBorder,
        }
      : undefined,
    variant === 'ghost'
      ? {
          backgroundColor: 'transparent',
        }
      : undefined,
    variant === 'danger'
      ? {
          backgroundColor: theme.colors.danger,
        }
      : undefined,
    style,
  ];

  return (
    <Animated.View style={[fullWidth ? styles.fullWidth : undefined, shakeStyle]}>
      <PressableScale
        accessibilityLabel={accessibilityLabel ?? label}
        accessibilityRole="button"
        disabled={isDisabled}
        onLayout={handleLayout}
        onPress={onPress}
        style={containerStyle}
      >
        {variant === 'primary' ? (
          <LinearGradient
            colors={[theme.colors.gradient[0], theme.colors.gradient[1]]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={[styles.gradientFill, { borderRadius: theme.radius.button }]}
          >
            {content}
          </LinearGradient>
        ) : (
          <View style={styles.standardFill}>{content}</View>
        )}
      </PressableScale>
      {state === 'error' && errorMessage ? (
        <Text
          style={[
            styles.errorText,
            { color: theme.colors.danger, fontFamily: theme.fontFamilies.uiMedium },
          ]}
        >
          {errorMessage}
        </Text>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  fullWidth: {
    width: '100%',
  },
  base: {
    minHeight: 50,
    overflow: 'hidden',
    justifyContent: 'center',
  },
  gradientFill: {
    minHeight: 50,
    paddingHorizontal: 20,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  standardFill: {
    minHeight: 50,
    paddingHorizontal: 20,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  innerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  label: {
    fontSize: 15,
    letterSpacing: 0.1,
  },
  errorText: {
    marginTop: 6,
    fontSize: 12,
    lineHeight: 16,
  },
});
