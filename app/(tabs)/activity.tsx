import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { Card, ErrorBoundary, GlassHeader, OfflinePill, Skeleton } from '@/components';
import { useBreakpoint } from '@/hooks/useBreakpoint';
import { useTheme } from '@/theme';

function ActivityTabContent() {
  const { theme } = useTheme();
  const { isTablet } = useBreakpoint();

  return (
    <View style={styles.flex}>
      <GlassHeader subtitle="Timeline & Search" title="Activity" />
      <OfflinePill />

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <View style={[styles.layout, isTablet ? styles.tabletLayout : undefined]}>
          <Card style={styles.pane}>
            <Text
              style={[
                styles.heading,
                { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold },
              ]}
            >
              Transactions Feed
            </Text>
            <View style={styles.rows}>
              {[0, 1, 2, 3, 4].map((index) => (
                <View key={index} style={styles.row}>
                  <Skeleton borderRadius={12} height={40} width={40} />
                  <View style={styles.lines}>
                    <Skeleton borderRadius={8} height={14} width="68%" />
                    <Skeleton borderRadius={8} height={12} width="42%" />
                  </View>
                  <Skeleton borderRadius={8} height={16} width={56} />
                </View>
              ))}
            </View>
          </Card>

          {isTablet ? (
            <Card style={styles.pane} variant="elevated">
              <Text
                style={[
                  styles.heading,
                  { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold },
                ]}
              >
                Selected Expense Detail
              </Text>
              <View style={styles.detailSkeletons}>
                <Skeleton borderRadius={16} height={52} width="55%" />
                <Skeleton borderRadius={12} height={18} width="80%" />
                <Skeleton borderRadius={12} height={18} width="60%" />
                <Skeleton borderRadius={16} height={110} width="100%" />
              </View>
            </Card>
          ) : null}
        </View>
      </ScrollView>
    </View>
  );
}

export default function ActivityTab() {
  return (
    <ErrorBoundary routeName="Activity">
      <ActivityTabContent />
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
  layout: {
    gap: 16,
  },
  tabletLayout: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  pane: {
    flex: 1,
  },
  heading: {
    fontSize: 16,
    marginBottom: 16,
  },
  rows: {
    gap: 14,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  lines: {
    flex: 1,
    gap: 6,
  },
  detailSkeletons: {
    gap: 14,
  },
});
