import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Sparkles } from 'lucide-react-native';

import {
  AnimatedNumber,
  AppButton,
  Card,
  Chip,
  ErrorBoundary,
  GlassHeader,
  OfflinePill,
  PressableScale,
  ProgressRing,
  Skeleton,
} from '@/components';
import { useBreakpoint } from '@/hooks/useBreakpoint';
import { showToast } from '@/lib/toastStore';
import { useTheme } from '@/theme';

function HomeTabContent() {
  const { theme } = useTheme();
  const { isTablet } = useBreakpoint();
  const router = useRouter();
  const [selectedQuick, setSelectedQuick] = useState<'today' | 'week' | 'month'>('today');

  const handleOpenGallery = useCallback(() => {
    router.push('/dev/gallery');
  }, [router]);

  const handlePreviewToast = useCallback(() => {
    showToast({
      message: 'Nice — ₹240 logged for lunch 🍔',
      variant: 'success',
      actionLabel: 'Undo',
      onAction: () => showToast({ message: 'Removed lunch entry', variant: 'info' }),
    });
  }, []);

  return (
    <View style={styles.flex}>
      <GlassHeader
        subtitle="Good morning, Sahib"
        title="Lumen"
        rightAction={
          <PressableScale
            accessibilityLabel="Open UI gallery"
            onPress={handleOpenGallery}
            style={[
              styles.galleryBtn,
              {
                backgroundColor: theme.colors.glassElevated,
                borderColor: theme.colors.glassBorder,
                borderRadius: theme.radius.chip,
              },
            ]}
          >
            <Sparkles size={18} color={theme.colors.accent} strokeWidth={1.75} />
          </PressableScale>
        }
      />

      <OfflinePill />

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          isTablet ? styles.tabletScrollContent : undefined,
        ]}
        showsVerticalScrollIndicator={false}
      >
        <Card variant="hero" style={styles.heroCard}>
          <View style={styles.heroRow}>
            <View style={styles.heroNumbers}>
              <Text
                style={[
                  styles.eyebrow,
                  { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiMedium },
                ]}
              >
                SAFE TO SPEND TODAY
              </Text>
              <AnimatedNumber value={1850} />
              <Text
                style={[
                  styles.microCopy,
                  { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
                ]}
              >
                ₹18,420 of ₹28,000 monthly budget remaining
              </Text>
            </View>
            <ProgressRing centerLabel="66%" centerSublabel="Budget" progress={0.66} size={96} />
          </View>

          <View style={styles.heroActions}>
            <AppButton
              icon={<Sparkles size={16} color="#F5F7FF" strokeWidth={1.75} />}
              label="Preview AI Toast"
              onPress={handlePreviewToast}
              variant="primary"
            />
            <AppButton label="UI Gallery" onPress={handleOpenGallery} variant="secondary" />
          </View>
        </Card>

        <View style={styles.chipsRow}>
          <Chip
            label="Today"
            onPress={() => setSelectedQuick('today')}
            selected={selectedQuick === 'today'}
          />
          <Chip
            label="This Week"
            onPress={() => setSelectedQuick('week')}
            selected={selectedQuick === 'week'}
          />
          <Chip
            label="This Month"
            onPress={() => setSelectedQuick('month')}
            selected={selectedQuick === 'month'}
          />
        </View>

        <Card>
          <Text
            style={[
              styles.sectionTitle,
              { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold },
            ]}
          >
            Recent Activity (Phase 2)
          </Text>
          <View style={styles.skeletonList}>
            {[0, 1, 2].map((item) => (
              <View key={item} style={styles.skeletonRow}>
                <Skeleton borderRadius={12} height={40} width={40} />
                <View style={styles.skeletonLines}>
                  <Skeleton borderRadius={8} height={14} width="62%" />
                  <Skeleton borderRadius={8} height={12} width="38%" />
                </View>
                <Skeleton borderRadius={8} height={16} width={64} />
              </View>
            ))}
          </View>
        </Card>
      </ScrollView>
    </View>
  );
}

export default function HomeTab() {
  return (
    <ErrorBoundary routeName="Home">
      <HomeTabContent />
    </ErrorBoundary>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  galleryBtn: {
    minHeight: 48,
    minWidth: 48,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    padding: 16,
    gap: 16,
    paddingBottom: 32,
  },
  tabletScrollContent: {
    paddingHorizontal: 28,
    maxWidth: 920,
    width: '100%',
    alignSelf: 'center',
  },
  heroCard: {
    width: '100%',
  },
  heroRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 16,
  },
  heroNumbers: {
    flex: 1,
    gap: 6,
  },
  eyebrow: {
    fontSize: 12,
    letterSpacing: 0.8,
  },
  microCopy: {
    fontSize: 13,
    lineHeight: 18,
  },
  heroActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    marginTop: 18,
  },
  chipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  sectionTitle: {
    fontSize: 16,
    marginBottom: 14,
  },
  skeletonList: {
    gap: 14,
  },
  skeletonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  skeletonLines: {
    flex: 1,
    gap: 6,
  },
});
