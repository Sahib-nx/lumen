import { Platform, StyleSheet, Text, View } from 'react-native';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { Sparkles } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '@/theme';
import { useBlurTarget } from './BlurTargetContext';
import { NAV_ITEMS } from './navItems';
import { PressableScale } from './PressableScale';

export interface GlassNavRailProps {
  activeRouteName: string;
  onSelectRoute: (routeName: string) => void;
}

export function GlassNavRail({ activeRouteName, onSelectRoute }: GlassNavRailProps) {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const blurTarget = useBlurTarget();
  const useAndroidBlur = Platform.OS === 'android' && Boolean(blurTarget?.current);

  return (
    <View
      style={[
        styles.railContainer,
        {
          paddingTop: insets.top + 16,
          paddingBottom: Math.max(insets.bottom, 16),
          paddingLeft: Math.max(insets.left, 10),
          borderRightColor: theme.colors.glassBorder,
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

      <View style={styles.brandMark}>
        <LinearGradient
          colors={[theme.colors.gradient[0], theme.colors.gradient[1]]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.brandBadge}
        >
          <Sparkles size={18} color="#F5F7FF" strokeWidth={1.75} />
        </LinearGradient>
        <Text
          style={[
            styles.brandTitle,
            { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.displayBold },
          ]}
        >
          Lumen
        </Text>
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
                  borderColor: focused ? theme.colors.glassHighlight : 'transparent',
                  backgroundColor: focused ? theme.colors.glassElevated : 'transparent',
                },
              ]}
            >
              {focused ? (
                <LinearGradient
                  colors={[theme.colors.gradient[0], theme.colors.gradient[1]]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={styles.railActiveDot}
                />
              ) : null}
              <Icon
                size={20}
                color={focused ? theme.colors.accent : theme.colors.textSecondary}
                strokeWidth={1.75}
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
    flexBasis: '20%',
    minWidth: 136,
    maxWidth: 196,
    borderRightWidth: 1,
    paddingRight: 10,
    overflow: 'hidden',
    gap: 20,
  },
  brandMark: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  brandBadge: {
    width: 34,
    height: 34,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandTitle: {
    fontSize: 18,
    letterSpacing: -0.4,
  },
  railItems: {
    gap: 6,
  },
  railItem: {
    minHeight: 48,
    borderWidth: 1,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  railActiveDot: {
    width: 4,
    height: 20,
    borderRadius: 999,
  },
  railLabel: {
    fontSize: 14,
  },
});
