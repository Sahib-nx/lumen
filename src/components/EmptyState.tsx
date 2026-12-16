import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useTheme } from '@/theme';
import { AppButton } from './AppButton';

export interface EmptyStateProps {
  icon: ReactNode;
  message: string;
  actionLabel: string;
  onAction: () => void;
}

export function EmptyState({ icon, message, actionLabel, onAction }: EmptyStateProps) {
  const { theme } = useTheme();

  return (
    <View style={styles.container}>
      <View
        style={[
          styles.iconBox,
          {
            backgroundColor: 'rgba(124, 92, 255, 0.14)',
            borderColor: theme.colors.glassBorder,
            borderRadius: theme.radius.button,
          },
        ]}
      >
        {icon}
      </View>
      <Text
        style={[
          styles.message,
          { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiMedium },
        ]}
      >
        {message}
      </Text>
      <AppButton label={actionLabel} onPress={onAction} variant="primary" />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 28,
    paddingHorizontal: 24,
    gap: 16,
  },
  iconBox: {
    width: 56,
    height: 56,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  message: {
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'center',
    maxWidth: 320,
  },
});
