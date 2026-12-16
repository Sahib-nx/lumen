import { lazy, Suspense } from 'react';
import { StyleSheet, View } from 'react-native';

import { Card, ErrorBoundary, GlassHeader, Skeleton } from '@/components';

const LazyInsightsScreen = lazy(() => import('@/features/insights/InsightsScreen'));

function InsightsSkeleton() {
  return (
    <View style={styles.flex}>
      <GlassHeader subtitle="Luma Analytics & Simulator" title="Insights" />
      <View style={styles.skeletonWrap}>
        <Card>
          <Skeleton borderRadius={12} height={74} />
        </Card>
        <Card>
          <Skeleton borderRadius={12} height={190} />
        </Card>
        <Card>
          <Skeleton borderRadius={12} height={160} />
        </Card>
      </View>
    </View>
  );
}

export default function InsightsTab() {
  return (
    <ErrorBoundary routeName="Insights">
      <Suspense fallback={<InsightsSkeleton />}>
        <LazyInsightsScreen />
      </Suspense>
    </ErrorBoundary>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  skeletonWrap: {
    padding: 16,
    gap: 14,
  },
});
