import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '@/theme';
import { LumenHorizontalLogo } from './LumenLogo';
import { NAV_ITEMS } from './navItems';
import { PressableScale } from './PressableScale';

export interface GlassNavRailProps {
  activeRouteName: string;
  onSelectRoute: (routeName: string) => void;
}

export function GlassNavRail({ activeRouteName, onSelectRoute }: GlassNavRailProps) {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <View
      style={[
        styles.railContainer,
        {
          paddingTop: insets.top + 18,
          paddingBottom: Math.max(insets.bottom, 16),
          paddingLeft: Math.max(insets.left, 14),
          borderRightColor: theme.colors.border,
          backgroundColor: theme.colors.surface,
        },
      ]}
    >
      <View style={styles.brandMark}>
        <LumenHorizontalLogo markSize={26} wordSize={20} />
      </View>

      <View style={styles.railItems}>
        {NAV_ITEMS.map((item) => {
          const focused = activeRouteName === item.name;
          const Icon = item.icon;
          return (
            <PressableScale
              key={item.name}
              accessibilityLabel={item.label}
              accessibilityRole="tab"
              accessibilityState={{ selected: focused }}
              haptic="selection"
              onPress={() => onSelectRoute(item.name)}
              style={[
                styles.railItem,
                {
                  borderRadius: theme.radius.button,
                  backgroundColor: focused ? theme.colors.primarySoft : 'transparent',
                },
              ]}
            >
              {focused ? (
                <View style={[styles.railActiveDot, { backgroundColor: theme.colors.primary }]} />
              ) : null}
              <Icon
                size={20}
                color={focused ? theme.colors.primary : theme.colors.textSecondary}
                strokeWidth={focused ? 2 : 1.75}
              />
              <Text
                numberOfLines={1}
                style={[
                  styles.railLabel,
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
            </PressableScale>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  railContainer: {
    width: 212,
    borderRightWidth: 1,
    paddingRight: 14,
  },
  brandMark: {
    paddingHorizontal: 10,
    marginBottom: 28,
  },
  railItems: {
    gap: 6,
  },
  railItem: {
    minHeight: 48,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    position: 'relative',
  },
  railActiveDot: {
    position: 'absolute',
    left: 0,
    width: 3,
    height: 22,
    borderRadius: 999,
  },
  railLabel: {
    fontSize: 14,
    flex: 1,
  },
});
