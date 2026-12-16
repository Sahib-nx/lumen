import { lazy, Suspense } from 'react';
import { StyleSheet, View } from 'react-native';

import { Skeleton } from '@/components';

const LazyCoachScreen = lazy(() => import('@/features/coach/CoachScreen'));

function CoachSkeletonFallback() {
  return (
    <View style={styles.container}>
      <Skeleton borderRadius={20} height={56} />
      <Skeleton borderRadius={24} height={170} />
      <Skeleton borderRadius={20} height={90} />
    </View>
  );
}

export default function CoachTab() {
  return (
    <Suspense fallback={<CoachSkeletonFallback />}>
      <LazyCoachScreen />
    </Suspense>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: 16,
    paddingTop: 56,
    gap: 16,
  },
});
