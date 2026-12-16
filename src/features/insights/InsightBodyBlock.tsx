import { StyleSheet, Text, View } from 'react-native';

import { useTheme } from '@/theme';

export function InsightBodyBlock({
  observation,
  whyItMatters,
  action,
}: {
  observation: string;
  whyItMatters: string;
  action: string;
}) {
  const { theme } = useTheme();
  return (
    <View style={styles.bodyStack}>
      <Text
        style={[
          styles.observation,
          { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold },
        ]}
      >
        {observation}
      </Text>
      <Text
        style={[
          styles.why,
          { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
        ]}
      >
        {whyItMatters}
      </Text>
      <View
        style={[
          styles.actionPill,
          {
            backgroundColor: theme.isDark
              ? 'rgba(255, 209, 102, 0.12)'
              : 'rgba(255, 209, 102, 0.24)',
            borderColor: theme.colors.aiBorder,
          },
        ]}
      >
        <Text
          style={[
            styles.actionText,
            { color: theme.colors.aiText, fontFamily: theme.fontFamilies.uiSemiBold },
          ]}
        >
          Action: {action}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bodyStack: { gap: 8 },
  observation: { fontSize: 14, lineHeight: 20 },
  why: { fontSize: 13, lineHeight: 19 },
  actionPill: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8 },
  actionText: { fontSize: 13, lineHeight: 18 },
});
