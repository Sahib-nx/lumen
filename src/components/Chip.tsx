import type { ReactNode } from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { useTheme } from '@/theme';
import { PressableScale } from './PressableScale';

export interface ChipProps {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  icon?: ReactNode;
  emoji?: string;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}

export function Chip({
  label,
  selected = false,
  onPress,
  icon,
  emoji,
  disabled = false,
  style,
}: ChipProps) {
  const { theme } = useTheme();

  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityState={{ selected, disabled }}
      disabled={disabled || !onPress}
      haptic="selection"
      onPress={onPress}
      style={[
        styles.chip,
        {
          borderRadius: theme.radius.chip,
          backgroundColor: selected ? theme.colors.primarySoft : theme.colors.surface,
          borderColor: selected ? theme.colors.primary : theme.colors.border,
        },
        style,
      ]}
    >
      <View style={styles.inner}>
        {emoji ? <Text style={styles.emoji}>{emoji}</Text> : icon}
        <Text
          numberOfLines={1}
          style={[
            styles.label,
            {
              color: selected ? theme.colors.primary : theme.colors.textSecondary,
              fontFamily: selected
                ? theme.fontFamilies.uiSemiBold
                : theme.fontFamilies.uiMedium,
            },
          ]}
        >
          {label}
        </Text>
      </View>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  chip: {
    minHeight: 48,
    borderWidth: 1,
    paddingHorizontal: 16,
    justifyContent: 'center',
    alignItems: 'center',
  },
  inner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  emoji: {
    fontSize: 15,
  },
  label: {
    fontSize: 14,
  },
});
