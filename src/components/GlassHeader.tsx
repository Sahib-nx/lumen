import type { ReactNode } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { BlurView } from 'expo-blur';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '@/theme';
import { useBlurTarget } from './BlurTargetContext';

export interface GlassHeaderProps {
  title: string;
  subtitle?: string;
  leftAction?: ReactNode;
  rightAction?: ReactNode;
}

export function GlassHeader({ title, subtitle, leftAction, rightAction }: GlassHeaderProps) {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const blurTarget = useBlurTarget();
  const useAndroidBlur = Platform.OS === 'android' && Boolean(blurTarget?.current);

  return (
    <View
      style={[
        styles.wrapper,
        {
          paddingTop: insets.top + 8,
          borderBottomColor: theme.colors.glassBorder,
          backgroundColor: theme.colors.glass,
        },
      ]}
    >
      <BlurView
        blurTarget={blurTarget ?? undefined}
        blurMethod={useAndroidBlur ? 'dimezisBlurViewSdk31Plus' : 'none'}
        intensity={45}
        tint={theme.colors.blurTint}
        style={StyleSheet.absoluteFill}
      />
      <View style={styles.row}>
        <View style={styles.leftSlot}>{leftAction}</View>
        <View style={styles.centerSlot}>
          {subtitle ? (
            <Text
              numberOfLines={1}
              style={[
                styles.subtitle,
                {
                  color: theme.colors.textSecondary,
                  fontFamily: theme.fontFamilies.uiMedium,
                },
              ]}
            >
              {subtitle}
            </Text>
          ) : null}
          <Text
            numberOfLines={1}
            style={[
              styles.title,
              {
                color: theme.colors.textPrimary,
                fontFamily: theme.fontFamilies.displayBold,
              },
            ]}
          >
            {title}
          </Text>
        </View>
        <View style={styles.rightSlot}>{rightAction}</View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    borderBottomWidth: 1,
    paddingBottom: 12,
    paddingHorizontal: 16,
    overflow: 'hidden',
  },
  row: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  leftSlot: {
    minWidth: 48,
    alignItems: 'flex-start',
    justifyContent: 'center',
  },
  centerSlot: {
    flex: 1,
    justifyContent: 'center',
  },
  rightSlot: {
    minWidth: 48,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  subtitle: {
    fontSize: 12,
    marginBottom: 2,
  },
  title: {
    fontSize: 20,
    letterSpacing: -0.4,
  },
});
