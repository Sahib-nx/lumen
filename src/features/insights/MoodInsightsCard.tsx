import { Smile } from 'lucide-react-native';
import { StyleSheet, Text, View } from 'react-native';

import { Card } from '@/components';
import type { MoodPatternReport } from '@/features/insights/analyticsTypes';
import { useTheme } from '@/theme';

export interface MoodInsightsCardProps {
  report: MoodPatternReport;
}

export function MoodInsightsCard({ report }: MoodInsightsCardProps) {
  const { theme } = useTheme();

  return (
    <Card variant="ai">
      <View style={styles.headerRow}>
        <View style={styles.titleRow}>
          <View style={[styles.aiDot, { backgroundColor: theme.colors.aiYellow }]} />
          <Smile color={theme.colors.aiText} size={16} strokeWidth={1.75} />
          <Text
            style={[
              styles.title,
              { color: theme.colors.aiText, fontFamily: theme.fontFamilies.uiBold },
            ]}
          >
            Spending Mood Pattern
          </Text>
        </View>
        {report.loggedWithMoodCount > 0 ? (
          <Text
            style={[
              styles.badge,
              { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiMedium },
            ]}
          >
            {report.loggedWithMoodCount} tagged
          </Text>
        ) : null}
      </View>

      <Text
        style={[
          styles.observation,
          { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold },
        ]}
      >
        {report.observation}
      </Text>
      <Text
        style={[
          styles.why,
          { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
        ]}
      >
        {report.whyItMatters}
      </Text>
      <View
        style={[
          styles.actionPill,
          {
            backgroundColor: theme.isDark ? 'rgba(255, 209, 102, 0.12)' : 'rgba(255, 209, 102, 0.24)',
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
          Action: {report.action}
        </Text>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  aiDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  title: {
    fontSize: 14,
  },
  badge: {
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  observation: {
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 6,
  },
  why: {
    fontSize: 13,
    lineHeight: 19,
    marginBottom: 8,
  },
  actionPill: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  actionText: {
    fontSize: 13,
    lineHeight: 18,
  },
});
