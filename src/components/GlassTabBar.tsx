import { useEffect, useState, type ComponentProps } from 'react';
import { Keyboard, Platform, StyleSheet, Text, View } from 'react-native';
import type { Tabs } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '@/theme';
import { NAV_ITEMS } from './navItems';
import { PressableScale } from './PressableScale';

type TabBarCallback = NonNullable<ComponentProps<typeof Tabs>['tabBar']>;
export type GlassTabBarProps = Parameters<TabBarCallback>[0];

export function GlassTabBar({ state, emitter, navigateToTab }: GlassTabBarProps) {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const [keyboardVisible, setKeyboardVisible] = useState(false);

  useEffect(() => {
    if (Platform.OS !== 'android') {
      return undefined;
    }
    const showSub = Keyboard.addListener('keyboardDidShow', () => setKeyboardVisible(true));
    const hideSub = Keyboard.addListener('keyboardDidHide', () => setKeyboardVisible(false));
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  if (Platform.OS === 'android' && keyboardVisible) {
    return null;
  }

  return (
    <View
      style={[
        styles.tabBarContainer,
        {
          paddingBottom: Math.max(insets.bottom, 10),
          borderTopColor: theme.colors.border,
          backgroundColor: theme.colors.surface,
        },
      ]}
    >
      <View style={styles.tabRow}>
        {state.routes.map((route, index) => {
          const item = NAV_ITEMS.find((entry) => entry.name === route.name);
          if (!item) {
            return null;
          }

          const focused = state.index === index;
          const Icon = item.icon;
          const activeColor = theme.colors.primary;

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
                  <View style={[styles.activeIndicator, { backgroundColor: activeColor }]} />
                ) : null}
                <View
                  style={[
                    styles.iconPill,
                    focused ? { backgroundColor: theme.colors.primarySoft } : undefined,
                  ]}
                >
                  <Icon
                    size={20}
                    color={focused ? activeColor : theme.colors.textSecondary}
                    strokeWidth={focused ? 2 : 1.75}
                  />
                </View>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.tabLabel,
                    {
                      color: focused ? activeColor : theme.colors.textSecondary,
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
    paddingTop: 6,
    paddingHorizontal: 8,
  },
  tabRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
  },
  tabItem: {
    flex: 1,
    minHeight: 52,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabInner: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    position: 'relative',
  },
  activeIndicator: {
    position: 'absolute',
    top: -6,
    width: 24,
    height: 2.5,
    borderRadius: 99,
  },
  iconPill: {
    paddingHorizontal: 14,
    paddingVertical: 5,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabLabel: {
    fontSize: 11,
  },
});
