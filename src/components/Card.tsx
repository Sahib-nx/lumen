import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { useTheme } from '@/theme';

export type CardVariant = 'default' | 'elevated' | 'hero' | 'ai';

export interface CardProps {
  children: ReactNode;
  variant?: CardVariant;
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
  padded?: boolean;
}

export function Card({
  children,
  variant = 'default',
  style,
  contentStyle,
  padded = true,
}: CardProps) {
  const { theme } = useTheme();

  const backgroundColor =
    variant === 'ai'
      ? theme.colors.aiSurface
      : variant === 'elevated'
        ? theme.colors.surfaceSecondary
        : theme.colors.surface;

  const borderColor =
    variant === 'ai' ? theme.colors.aiBorder : theme.colors.border;

  return (
    <View
      style={[
        styles.base,
        !theme.isDark && variant !== 'elevated' ? theme.shadows.subtleCard : undefined,
        {
          borderRadius: theme.radius.card,
          backgroundColor,
          borderColor,
        },
        style,
      ]}
    >
      {variant === 'ai' ? (
        <View
          pointerEvents="none"
          style={[styles.aiAccentStripe, { backgroundColor: theme.colors.aiYellow }]}
        />
      ) : null}
      <View style={[padded ? styles.padded : undefined, contentStyle]}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  base: {
    borderWidth: 1,
    overflow: 'hidden',
  },
  aiAccentStripe: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: 4,
  },
  padded: {
    padding: 16,
  },
});
