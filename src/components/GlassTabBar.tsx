import type { ComponentProps } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import type { Tabs } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '@/theme';
import { useBlurTarget } from './BlurTargetContext';
import { NAV_ITEMS } from './navItems';
import { PressableScale } from './PressableScale';

type TabBarCallback = NonNullable<ComponentProps<typeof Tabs>['tabBar']>;
export type GlassTabBarProps = Parameters<TabBarCallback>[0];

export function GlassTabBar({ state, emitter, navigateToTab }: GlassTabBarProps) {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const blurTarget = useBlurTarget();
  const useAndroidBlur = Platform.OS === 'android' && Boolean(blurTarget?.current);

  return (
    <View
      style={[
        styles.tabBarContainer,
        {
          paddingBottom: Math.max(insets.bottom, 10),
          borderTopColor: theme.colors.glassBorder,
          backgroundColor: theme.colors.glass,
        },
      ]}
    >
      <BlurView
        blurTarget={blurTarget ?? undefined}
        blurMethod={useAndroidBlur ? 'dimezisBlurViewSdk31Plus' : 'none'}
        intensity={50}
        tint={theme.colors.blurTint}
        style={StyleSheet.absoluteFill}
      />

      <View style={styles.tabRow}>
        {state.routes.map((route, index) => {
          const item = NAV_ITEMS.find((entry) => entry.name === route.name);
          if (!item) {
            return null;
          }

          const focused = state.index === index;
          const Icon = item.icon;

          const handlePress = () => {
            const event = emitter.emit({
              type: 'tabPress',
              target: route.key,
              canPreventDefault: true,
            });
            if (!focused && !event.defaultPrevented) {
              navigateToTab(route.key);
            }
          };

          return (
            <PressableScale
              key={route.key}
              accessibilityLabel={item.label}
              accessibilityRole="tab"
              accessibilityState={{ selected: focused }}
              haptic="selection"
              onPress={handlePress}
              style={styles.tabItem}
            >
              <View style={styles.tabInner}>
                {focused ? (
                  <LinearGradient
                    colors={[theme.colors.gradient[0], theme.colors.gradient[1]]}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 1 }}
                    style={styles.activeGlowPill}
                  />
                ) : null}
                <Icon
                  size={20}
                  color={focused ? '#F5F7FF' : theme.colors.textSecondary}
                  strokeWidth={1.75}
                />
                <Text
                  numberOfLines={1}
                  style={[
                    styles.tabLabel,
                    {
                      color: focused ? theme.colors.textPrimary : theme.colors.textSecondary,
                      fontFamily: focused
                        ? theme.fontFamilies.uiSemiBold
                        : theme.fontFamilies.uiMedium,
                    },
                  ]}
                >
                  {item.label}
                </Text>
              </View>
            </PressableScale>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  tabBarContainer: {
    borderTopWidth: 1,
    paddingTop: 8,
    paddingHorizontal: 8,
    overflow: 'hidden',
  },
  tabRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
  },
  tabItem: {
    minHeight: 52,
    minWidth: 56,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabInner: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  activeGlowPill: {
    position: 'absolute',
    top: -2,
    width: 44,
    height: 30,
    borderRadius: 999,
    opacity: 0.9,
  },
  tabLabel: {
    fontSize: 11,
  },
});
