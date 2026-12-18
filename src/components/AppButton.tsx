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

  const isBusy = state === 'loading' || state === 'success';
  const isDisabled = disabled || isBusy;

  const textColor =
    variant === 'primary'
      ? theme.colors.onPrimary
      : variant === 'danger'
        ? '#FFFFFF'
        : variant === 'ghost'
          ? theme.colors.primary
          : theme.colors.textPrimary;

  const containerColors: ViewStyle =
    variant === 'primary'
      ? { backgroundColor: theme.colors.primary }
      : variant === 'danger'
        ? { backgroundColor: theme.colors.coral }
        : variant === 'secondary'
          ? {
              backgroundColor: theme.colors.surfaceSecondary,
              borderWidth: 1,
              borderColor: theme.colors.border,
            }
          : { backgroundColor: 'transparent' };

  return (
    <Animated.View style={[styles.wrap, fullWidth ? styles.fullWidth : undefined, shakeStyle]}>
      <PressableScale
        accessibilityLabel={accessibilityLabel ?? label}
        accessibilityRole="button"
        containerStyle={fullWidth ? styles.fullWidth : undefined}
        disabled={isDisabled}
        onLayout={handleLayout}
        onPress={onPress}
        style={[
          styles.base,
          {
            borderRadius: theme.radius.button,
            minWidth: !fullWidth && state !== 'idle' ? lockedWidth : undefined,
            width: fullWidth ? '100%' : undefined,
          },
          containerColors,
          style,
        ]}
      >
        <View style={styles.standardFill}>
          <View style={styles.innerRow}>
            {state === 'loading' ? (
              <ActivityIndicator size="small" color={textColor} />
            ) : state === 'success' ? (
              <>
                <Check size={18} color={textColor} strokeWidth={2} />
                <Text
                  maxFontSizeMultiplier={2}
                  numberOfLines={2}
                  style={[styles.label, { color: textColor, fontFamily: theme.fontFamilies.uiSemiBold }]}
                >
                  {successLabel}
                </Text>
              </>
            ) : (
              <>
                {state === 'error' ? (
                  <View style={styles.iconSlot}>
                    <AlertCircle size={18} color={textColor} strokeWidth={1.75} />
                  </View>
                ) : icon ? (
                  <View style={styles.iconSlot}>{icon}</View>
                ) : null}
                <Text
                  maxFontSizeMultiplier={2}
                  numberOfLines={2}
                  style={[styles.label, { color: textColor, fontFamily: theme.fontFamilies.uiSemiBold }]}
                >
                  {label}
                </Text>
              </>
            )}
          </View>
        </View>
      </PressableScale>
      {state === 'error' && errorMessage ? (
        <Text
          maxFontSizeMultiplier={2}
          style={[
            styles.errorText,
            {
              color: theme.isDark ? theme.colors.textPrimary : theme.colors.coral,
              backgroundColor: theme.isDark ? theme.colors.coral : 'transparent',
              borderRadius: theme.isDark ? 6 : 0,
              paddingHorizontal: theme.isDark ? 8 : 0,
              paddingVertical: theme.isDark ? 4 : 0,
              fontFamily: theme.fontFamilies.uiMedium,
            },
          ]}
        >
          {errorMessage}
        </Text>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexShrink: 1, maxWidth: '100%', minWidth: 0 },
  fullWidth: { width: '100%' },
  base: { minHeight: 50, maxWidth: '100%', minWidth: 0, overflow: 'hidden', justifyContent: 'center' },
  standardFill: { minHeight: 50, paddingHorizontal: 14, paddingVertical: 12, alignItems: 'center', justifyContent: 'center' },
  innerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, flexShrink: 1, maxWidth: '100%' },
  iconSlot: { flexShrink: 0, alignItems: 'center', justifyContent: 'center' },
  label: { fontSize: 15, letterSpacing: 0.1, flexShrink: 1, textAlign: 'center' },
  errorText: { marginTop: 6, fontSize: 12, lineHeight: 16 },
});
