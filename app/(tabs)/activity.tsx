import { lazy, Suspense } from 'react';
import { StyleSheet, View } from 'react-native';

import { ErrorBoundary, GlassHeader, Skeleton } from '@/components';

const LazyActivityScreen = lazy(() => import('@/features/activity/ActivityScreen'));

function ActivitySkeleton() {
  return (
    <View style={styles.flex}>
      <GlassHeader subtitle="Loading ledger…" title="Activity" />
      <View style={styles.skeletonWrap}>
        <Skeleton borderRadius={14} height={48} />
        <Skeleton borderRadius={16} height={68} />
        <Skeleton borderRadius={16} height={68} />
        <Skeleton borderRadius={16} height={68} />
      </View>
    </View>
  );
}

export default function ActivityTab() {
  return (
    <ErrorBoundary routeName="Activity">
      <Suspense fallback={<ActivitySkeleton />}>
        <LazyActivityScreen />
      </Suspense>
    </ErrorBoundary>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  skeletonWrap: { padding: 16, gap: 12 },
});
