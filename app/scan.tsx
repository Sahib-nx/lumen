import { lazy, Suspense } from 'react';
import { StyleSheet, View } from 'react-native';

import { ErrorBoundary, Skeleton } from '@/components';

const LazyReceiptScannerScreen = lazy(
  () => import('@/features/scan/ReceiptScannerScreen')
);

function ScanSkeletonFallback() {
  return (
    <View style={styles.container}>
      <Skeleton borderRadius={20} height={56} />
      <Skeleton borderRadius={24} height={320} />
      <Skeleton borderRadius={24} height={140} />
    </View>
  );
}

export default function ScanRoute() {
  return (
    <ErrorBoundary routeName="ScanReceipt">
      <Suspense fallback={<ScanSkeletonFallback />}>
        <LazyReceiptScannerScreen />
      </Suspense>
    </ErrorBoundary>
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
