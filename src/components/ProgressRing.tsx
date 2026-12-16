import { useEffect, useMemo, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Canvas, Path, Skia, SweepGradient, vec } from '@shopify/react-native-skia';
import { Easing, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';

import { getHealthRingColors } from '@/lib/utils/formatters';
import { useTheme } from '@/theme';

export { getHealthRingColors };

export interface ProgressRingProps {
  progress: number;
  size?: number;
  strokeWidth?: number;
  colorMode?: 'gradient' | 'health';
  centerLabel?: string;
  centerSublabel?: string;
  children?: ReactNode;
}

export function ProgressRing({
  progress,
  size = 112,
  strokeWidth = 10,
  colorMode = 'gradient',
  centerLabel,
  centerSublabel,
  children,
}: ProgressRingProps) {
  const { theme } = useTheme();
  const reducedMotion = useReducedMotion();
  const clamped = Math.max(0, Math.min(1, progress));
  const animatedEnd = useSharedValue(reducedMotion ? clamped : 0);

  useEffect(() => {
    if (reducedMotion) {
      animatedEnd.set(clamped);
      return;
    }
    animatedEnd.set(
      withTiming(clamped, {
        duration: 750,
        easing: Easing.out(Easing.cubic),
      })
    );
  }, [animatedEnd, clamped, reducedMotion]);

  const center = size / 2;
  const radius = (size - strokeWidth) / 2;

  const ringPath = useMemo(() => {
    return Skia.PathBuilder.Make()
      .addArc(
        {
          x: strokeWidth / 2,
          y: strokeWidth / 2,
          width: radius * 2,
          height: radius * 2,
        },
        -90,
        360
      )
      .detach();
  }, [radius, strokeWidth]);

  const sweepColors =
    colorMode === 'health'
      ? [...getHealthRingColors(progress, theme.colors)]
      : [theme.colors.gradient[0], theme.colors.gradient[1], theme.colors.gradient[0]];

  return (
    <View style={[styles.container, { width: size, height: size }]}>
      <Canvas style={StyleSheet.absoluteFill}>
        <Path
          color={theme.colors.glassElevated}
          path={ringPath}
          strokeCap="round"
          strokeWidth={strokeWidth}
          style="stroke"
        />
        <Path
          end={animatedEnd}
          path={ringPath}
          start={0}
          strokeCap="round"
          strokeWidth={strokeWidth}
          style="stroke"
        >
          <SweepGradient c={vec(center, center)} colors={sweepColors} />
        </Path>
      </Canvas>

      <View style={styles.center}>
        {children ?? (
          <>
            {centerLabel ? (
              <Text
                style={[
                  styles.label,
                  { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.displayBold },
                ]}
              >
                {centerLabel}
              </Text>
            ) : null}
            {centerSublabel ? (
              <Text
                style={[
                  styles.sublabel,
                  { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiMedium },
                ]}
              >
                {centerSublabel}
              </Text>
            ) : null}
          </>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { alignItems: 'center', justifyContent: 'center' },
  center: { alignItems: 'center', justifyContent: 'center' },
  label: { fontSize: 20, letterSpacing: -0.4, fontVariant: ['tabular-nums'] },
  sublabel: { fontSize: 12, marginTop: 2 },
});
