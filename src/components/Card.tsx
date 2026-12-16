import type { ReactNode } from 'react';
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';

import { useTheme } from '@/theme';
import { useBlurTarget } from './BlurTargetContext';

export type CardVariant = 'default' | 'elevated' | 'hero';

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
  const blurTarget = useBlurTarget();

  if (variant === 'hero') {
    const useAndroidBlur = Platform.OS === 'android' && Boolean(blurTarget?.current);

    return (
      <View
        style={[
          styles.base,
          theme.shadows.primaryGlow,
          {
            borderRadius: theme.radius.card,
            borderColor: theme.colors.glassHighlight,
            backgroundColor: theme.colors.glassElevated,
          },
          style,
        ]}
      >
        <BlurView
          blurTarget={blurTarget ?? undefined}
          blurMethod={useAndroidBlur ? 'dimezisBlurViewSdk31Plus' : 'none'}
          intensity={36}
          tint={theme.colors.blurTint}
          style={StyleSheet.absoluteFill}
        />
        <LinearGradient
          colors={['rgba(124, 92, 255, 0.22)', 'rgba(34, 211, 238, 0.12)']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
        <View
          pointerEvents="none"
          style={[styles.topHighlight, { backgroundColor: theme.colors.glassHighlight }]}
        />
        <View style={[padded ? styles.padded : undefined, contentStyle]}>{children}</View>
      </View>
    );
  }

  return (
    <View
      style={[
        styles.base,
        {
          borderRadius: theme.radius.card,
          backgroundColor:
            variant === 'elevated' ? theme.colors.glassElevated : theme.colors.glass,
          borderColor: theme.colors.glassBorder,
        },
        style,
      ]}
    >
      <View
        pointerEvents="none"
        style={[styles.topHighlight, { backgroundColor: theme.colors.glassHighlight }]}
      />
      <View style={[padded ? styles.padded : undefined, contentStyle]}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  base: {
    borderWidth: 1,
    overflow: 'hidden',
  },
  topHighlight: {
    position: 'absolute',
    top: 0,
    left: 16,
    right: 16,
    height: 1,
    opacity: 0.7,
  },
  padded: {
    padding: 20,
  },
});
