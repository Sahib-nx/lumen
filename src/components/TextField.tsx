import { useCallback, useEffect, useState, type ReactNode } from 'react';
import {
  Platform,
  StyleSheet,
  Text,
  TextInput,
  View,
  type NativeSyntheticEvent,
  type TargetedEvent,
  type TextInputProps,
} from 'react-native';
import Animated, {
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { useTheme } from '@/theme';

export interface TextFieldProps extends Omit<TextInputProps, 'style'> {
  label: string;
  value: string;
  onChangeText: (text: string) => void;
  error?: string;
  helperText?: string;
  rightSlot?: ReactNode;
}

export function TextField({
  label,
  value,
  onChangeText,
  error,
  helperText,
  rightSlot,
  onFocus,
  onBlur,
  ...rest
}: TextFieldProps) {
  const { theme } = useTheme();
  const reducedMotion = useReducedMotion();
  const [focused, setFocused] = useState(false);

  const isFloating = focused || value.length > 0;
  const floatProgress = useSharedValue(isFloating ? 1 : 0);

  useEffect(() => {
    const target = isFloating ? 1 : 0;
    if (reducedMotion) {
      floatProgress.value = target;
    } else {
      floatProgress.value = withTiming(target, { duration: 160 });
    }
  }, [floatProgress, isFloating, reducedMotion]);

  const labelStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: interpolate(floatProgress.value, [0, 1], [13, 0]) },
      { scale: interpolate(floatProgress.value, [0, 1], [1, 0.78]) },
    ],
  }));

  const handleFocus = useCallback(
    (e: NativeSyntheticEvent<TargetedEvent>) => {
      setFocused(true);
      onFocus?.(e);
    },
    [onFocus]
  );

  const handleBlur = useCallback(
    (e: NativeSyntheticEvent<TargetedEvent>) => {
      setFocused(false);
      onBlur?.(e);
    },
    [onBlur]
  );

  const borderColor = error
    ? theme.colors.coral
    : focused
      ? theme.colors.primary
      : theme.colors.border;

  const labelColor = error
    ? theme.colors.coral
    : focused
      ? theme.colors.primary
      : theme.colors.textSecondary;

  return (
    <View style={styles.wrapper}>
      <View
        style={[
          styles.container,
          {
            borderColor,
            backgroundColor: theme.colors.surface,
            borderRadius: theme.radius.button,
          },
        ]}
      >
        <View style={styles.inputColumn}>
          <Animated.Text
            numberOfLines={1}
            pointerEvents="none"
            style={[
              styles.label,
              labelStyle,
              {
                color: labelColor,
                fontFamily: theme.fontFamilies.uiMedium,
              },
            ]}
          >
            {label}
          </Animated.Text>
          <TextInput
            onBlur={handleBlur}
            onChangeText={onChangeText}
            onFocus={handleFocus}
            placeholderTextColor={theme.colors.textMuted}
            selectionColor={theme.colors.accent}
            style={[
              styles.input,
              Platform.OS === 'web' ? ({ outlineStyle: 'none', outlineWidth: 0 } as never) : undefined,
              {
                color: theme.colors.textPrimary,
                fontFamily: theme.fontFamilies.uiRegular,
              },
            ]}
            value={value}
            {...rest}
            placeholder={isFloating ? rest.placeholder : undefined}
          />
        </View>
        {rightSlot ? <View style={styles.rightSlot}>{rightSlot}</View> : null}
      </View>

      {error ? (
        <Text
          style={[
            styles.feedback,
            { color: theme.colors.danger, fontFamily: theme.fontFamilies.uiMedium },
          ]}
        >
          {error}
        </Text>
      ) : helperText ? (
        <Text
          style={[
            styles.feedback,
            { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
          ]}
        >
          {helperText}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    width: '100%',
    minWidth: 0,
  },
  container: {
    minHeight: 58,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingTop: 18,
    paddingBottom: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  inputColumn: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
  },
  label: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: -12,
    fontSize: 15,
    transformOrigin: 'left top',
  },
  input: {
    fontSize: 16,
    paddingTop: 4,
    paddingBottom: 2,
    minHeight: 28,
    minWidth: 0,
  },
  rightSlot: {
    minWidth: 48,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  feedback: {
    marginTop: 6,
    marginLeft: 4,
    fontSize: 12,
    lineHeight: 16,
  },
});
