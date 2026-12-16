import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { WifiOff } from 'lucide-react-native';
import Animated, { FadeInDown, FadeOutUp, useReducedMotion } from 'react-native-reanimated';

import { useTheme } from '@/theme';

export interface OfflinePillProps {
  forceVisible?: boolean;
}

export function OfflinePill({ forceVisible = false }: OfflinePillProps) {
  const { theme } = useTheme();
  const reducedMotion = useReducedMotion();
  const [isOffline, setIsOffline] = useState(false);

  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener((state) => {
      const offline = state.isConnected === false || state.isInternetReachable === false;
      setIsOffline(offline);
    });
    return unsubscribe;
  }, []);

  if (!isOffline && !forceVisible) {
    return null;
  }

  return (
    <Animated.View
      entering={reducedMotion ? undefined : FadeInDown.duration(200)}
      exiting={reducedMotion ? undefined : FadeOutUp.duration(180)}
      style={styles.wrapper}
    >
      <View
        accessibilityLiveRegion="polite"
        accessibilityRole="text"
        style={[
          styles.pill,
          {
            backgroundColor: theme.colors.surfaceSecondary,
            borderColor: theme.colors.border,
            borderRadius: theme.radius.chip,
          },
        ]}
      >
        <WifiOff size={14} color={theme.colors.textSecondary} strokeWidth={1.75} />
        <Text
          maxFontSizeMultiplier={2}
          style={[
            styles.text,
            { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiSemiBold },
          ]}
        >
          Offline. Changes will sync.
        </Text>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    alignItems: 'center',
    paddingVertical: 6,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  text: {
    fontSize: 12,
  },
});
