import { memo } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { BlurMask, Canvas, Circle, Fill } from '@shopify/react-native-skia';

import { useTheme } from '@/theme';

function AuroraBackgroundComponent() {
  const { theme } = useTheme();
  const { width, height } = useWindowDimensions();

  const violetRadius = Math.max(width, height) * 0.44;
  const aquaRadius = Math.max(width, height) * 0.4;

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Canvas style={StyleSheet.absoluteFill}>
        <Fill color={theme.colors.bg} />
        <Circle cx={width * 0.14} cy={height * 0.12} r={violetRadius} color={theme.colors.orbViolet}>
          <BlurMask blur={110} style="normal" />
        </Circle>
        <Circle cx={width * 0.88} cy={height * 0.84} r={aquaRadius} color={theme.colors.orbAqua}>
          <BlurMask blur={110} style="normal" />
        </Circle>
      </Canvas>
    </View>
  );
}

export const AuroraBackground = memo(AuroraBackgroundComponent);
