import { lazy, Suspense } from 'react';
import { StyleSheet, View } from 'react-native';

import { Card, ErrorBoundary, GlassHeader, Skeleton } from '@/components';

const LazySettingsScreen = lazy(() => import('@/features/settings/SettingsScreen'));

function SettingsSkeleton() {
  return (
    <View style={styles.flex}>
      <GlassHeader subtitle="Preferences & Account" title="Settings" />
      <View style={styles.skeletonWrap}>
        <Card>
          <Skeleton borderRadius={12} height={90} />
        </Card>
        <Card>
          <Skeleton borderRadius={12} height={110} />
        </Card>
      </View>
    </View>
  );
}

export default function SettingsTab() {
  return (
    <ErrorBoundary routeName="Settings">
      <Suspense fallback={<SettingsSkeleton />}>
        <LazySettingsScreen />
      </Suspense>
    </ErrorBoundary>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  skeletonWrap: { padding: 16, gap: 14 },
});
