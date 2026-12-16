import { memo } from 'react';
import { StyleSheet, View } from 'react-native';

import { useTheme } from '@/theme';

function AuroraBackgroundComponent() {
  const { theme } = useTheme();
  return <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: theme.colors.bg }]} />;
}

export const AuroraBackground = memo(AuroraBackgroundComponent);
