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
        style={[
          styles.pill,
          {
            backgroundColor: 'rgba(251, 191, 36, 0.16)',
            borderColor: 'rgba(251, 191, 36, 0.42)',
            borderRadius: theme.radius.chip,
          },
        ]}
      >
        <WifiOff size={14} color={theme.colors.warning} strokeWidth={1.75} />
        <Text
          style={[
            styles.text,
            { color: theme.colors.warning, fontFamily: theme.fontFamilies.uiSemiBold },
          ]}
        >
          Offline — changes will sync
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
