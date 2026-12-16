import { ScrollView, StyleSheet, Text, View } from 'react-native';

import {
  Card,
  ErrorBoundary,
  GlassHeader,
  OfflinePill,
  ProgressRing,
  Skeleton,
} from '@/components';
import { useBreakpoint } from '@/hooks/useBreakpoint';
import { useTheme } from '@/theme';

function InsightsTabContent() {
  const { theme } = useTheme();
  const { isTablet } = useBreakpoint();

  return (
    <View style={styles.flex}>
      <GlassHeader subtitle="Trends & Category Velocity" title="Insights" />
      <OfflinePill />

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <View style={[styles.grid, isTablet ? styles.tabletGrid : undefined]}>
          <Card style={styles.card} variant="hero">
            <View style={styles.ringRow}>
              <ProgressRing centerLabel="72%" centerSublabel="On track" progress={0.72} size={108} />
              <View style={styles.ringText}>
                <Text
                  style={[
                    styles.title,
                    { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.displayBold },
                  ]}
                >
                  Monthly Pace
                </Text>
                <Text
                  style={[
                    styles.subtitle,
                    { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
                  ]}
                >
                  Charts and category breakdowns will appear here in Phase 4.
                </Text>
              </View>
            </View>
          </Card>

          <Card style={styles.card}>
            <Text
              style={[
                styles.sectionTitle,
                { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold },
              ]}
            >
              Spending Breakdown
            </Text>
            <View style={styles.bars}>
              <Skeleton borderRadius={14} height={120} width="100%" />
              <Skeleton borderRadius={10} height={16} width="78%" />
              <Skeleton borderRadius={10} height={16} width="56%" />
            </View>
          </Card>
        </View>
      </ScrollView>
    </View>
  );
}

export default function InsightsTab() {
  return (
    <ErrorBoundary routeName="Insights">
      <InsightsTabContent />
    </ErrorBoundary>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 32,
  },
  grid: {
    gap: 16,
  },
  tabletGrid: {
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  card: {
    flex: 1,
  },
  ringRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  ringText: {
    flex: 1,
    gap: 6,
  },
  title: {
    fontSize: 20,
    letterSpacing: -0.4,
  },
  subtitle: {
    fontSize: 14,
    lineHeight: 20,
  },
  sectionTitle: {
    fontSize: 16,
    marginBottom: 14,
  },
  bars: {
    gap: 12,
  },
});
