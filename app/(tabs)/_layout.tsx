import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Tabs, useRouter } from 'expo-router';

import { GlassNavRail } from '@/components/GlassNavRail';
import { GlassTabBar } from '@/components/GlassTabBar';
import { useBreakpoint } from '@/hooks/useBreakpoint';
import { useDailyPulseSync } from '@/lib/notifications/useDailyPulseSync';
import { useTheme } from '@/theme';

export default function TabsLayout() {
  const { theme } = useTheme();
  const { isTablet } = useBreakpoint();
  const router = useRouter();
  const [activeRoute, setActiveRoute] = useState('index');
  useDailyPulseSync();

  const handleSelectRailRoute = useCallback(
    (routeName: string) => {
      setActiveRoute(routeName);
      if (routeName === 'index') {
        router.navigate('/(tabs)');
      } else if (routeName === 'activity') {
        router.navigate('/(tabs)/activity');
      } else if (routeName === 'insights') {
        router.navigate('/(tabs)/insights');
      } else if (routeName === 'coach') {
        router.navigate('/(tabs)/coach');
      } else if (routeName === 'settings') {
        router.navigate('/(tabs)/settings');
      }
    },
    [router]
  );

  return (
    <View
      style={[
        styles.root,
        { backgroundColor: theme.colors.bg, flexDirection: isTablet ? 'row' : 'column' },
      ]}
    >
      {isTablet ? (
        <GlassNavRail activeRouteName={activeRoute} onSelectRoute={handleSelectRailRoute} />
      ) : null}

      <View style={styles.content}>
        <Tabs
          screenListeners={{
            state: (event) => {
              const navState = event.data?.state;
              if (navState && typeof navState.index === 'number') {
                const route = navState.routes[navState.index];
                if (route?.name) {
                  setActiveRoute(route.name);
                }
              }
            },
          }}
          screenOptions={{
            lazy: true,
            headerShown: false,
            sceneStyle: { backgroundColor: theme.colors.bg },
          }}
          tabBar={(props) => (isTablet ? null : <GlassTabBar {...props} />)}
        >
          <Tabs.Screen name="index" options={{ title: 'Home' }} />
          <Tabs.Screen name="activity" options={{ title: 'Activity' }} />
          <Tabs.Screen name="insights" options={{ title: 'Insights' }} />
          <Tabs.Screen name="coach" options={{ title: 'Coach' }} />
          <Tabs.Screen name="settings" options={{ title: 'Settings' }} />
        </Tabs>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  content: {
    flex: 1,
  },
});
