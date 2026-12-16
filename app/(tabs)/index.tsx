import { useCallback, useMemo } from 'react';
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
  SyncingDot,
} from '@/components';
import { useBudgets } from '@/features/budgets/api';
import { useCategories } from '@/features/categories/api';
import { useProfile } from '@/features/profile/api';
import { addTransaction, useSummary } from '@/features/transactions/api';
import { useBreakpoint } from '@/hooks/useBreakpoint';
import { showToast } from '@/lib/toastStore';
import { fromMinorUnits, getMonthKey } from '@/lib/utils/date';
import { useTheme } from '@/theme';
import { CURRENCY_MAP } from '@/types/finance';

function HomeTabContent() {
  const { theme } = useTheme();
  const { isTablet } = useBreakpoint();
  const router = useRouter();
  const currentMonth = useMemo(() => getMonthKey(), []);

  const { profile, loading: profileLoading, hasPendingWrites: profileSyncing } = useProfile();
  const { summary, hasPendingWrites: summarySyncing } = useSummary(currentMonth);
  const { budgets } = useBudgets(currentMonth);
  const { categories } = useCategories();

  const currencyMeta = CURRENCY_MAP[profile?.currency ?? 'INR'];
  const overallBudget = budgets.find((item) => item.categoryId === 'overall');
  const budgetMajor = overallBudget
    ? fromMinorUnits(overallBudget.limit, currencyMeta.minorMultiplier)
    : 0;
  const spentMajor = fromMinorUnits(summary.totalSpent, currencyMeta.minorMultiplier);
  const remainingMajor = Math.max(0, budgetMajor - spentMajor);
  const progress = budgetMajor > 0 ? Math.min(1, spentMajor / budgetMajor) : 0;

  const handleQuickDemoLog = useCallback(() => {
    const sampleMinor = 240 * currencyMeta.minorMultiplier;
    addTransaction({
      amount: sampleMinor,
      type: 'expense',
      categoryId: 'food',
      merchant: 'Lunch Spot',
      note: 'Quick sample expense',
      date: new Date(),
      source: 'manual',
    });
    showToast({
      message: `Nice — ${currencyMeta.symbol}240 logged for lunch 🍔`,
      variant: 'success',
    });
  }, [currencyMeta.minorMultiplier, currencyMeta.symbol]);

  const greetingName = profile?.name?.split(' ')[0] ?? 'there';

  return (
    <View style={styles.flex}>
      <GlassHeader
        subtitle={`Good day, ${greetingName}`}
        title="Lumen"
        rightAction={
          <View style={styles.headerActions}>
            <SyncingDot visible={profileSyncing || summarySyncing} />
            <PressableScale
              accessibilityLabel="Open UI gallery"
              onPress={() => router.push('/dev/gallery')}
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
          </View>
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
          {profileLoading ? (
            <View style={styles.heroSkeleton}>
              <Skeleton borderRadius={12} height={16} width="45%" />
              <Skeleton borderRadius={16} height={46} width="60%" />
              <Skeleton borderRadius={12} height={14} width="75%" />
            </View>
          ) : (
            <View style={styles.heroRow}>
              <View style={styles.heroNumbers}>
                <Text
                  style={[
                    styles.eyebrow,
                    { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiMedium },
                  ]}
                >
                  {budgetMajor > 0 ? 'REMAINING THIS MONTH' : 'SPENT THIS MONTH'}
                </Text>
                <AnimatedNumber
                  prefix={currencyMeta.symbol}
                  value={budgetMajor > 0 ? Math.round(remainingMajor) : Math.round(spentMajor)}
                />
                <Text
                  style={[
                    styles.microCopy,
                    { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
                  ]}
                >
                  {budgetMajor > 0
                    ? `${currencyMeta.symbol}${Math.round(spentMajor).toLocaleString()} spent of ${currencyMeta.symbol}${Math.round(budgetMajor).toLocaleString()} budget`
                    : `${categories.length} categories synced offline`}
                </Text>
              </View>
              <ProgressRing
                centerLabel={`${Math.round(progress * 100)}%`}
                centerSublabel="Used"
                progress={progress}
                size={96}
              />
            </View>
          )}

          <View style={styles.heroActions}>
            <AppButton
              icon={<Sparkles size={16} color="#F5F7FF" strokeWidth={1.75} />}
              label={`Test Log ${currencyMeta.symbol}240`}
              onPress={handleQuickDemoLog}
              variant="primary"
            />
            <AppButton
              label="UI Gallery"
              onPress={() => router.push('/dev/gallery')}
              variant="secondary"
            />
          </View>
        </Card>

        <Card>
          <Text
            style={[
              styles.sectionTitle,
              { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold },
            ]}
          >
            Seeded Categories ({categories.length})
          </Text>
          <View style={styles.chipsRow}>
            {categories.slice(0, 6).map((cat) => (
              <Chip key={cat.id} emoji={cat.emoji} label={cat.name} />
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
  flex: { flex: 1 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  galleryBtn: {
    minHeight: 48,
    minWidth: 48,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: { padding: 16, gap: 16, paddingBottom: 32 },
  tabletScrollContent: { paddingHorizontal: 28, maxWidth: 920, width: '100%', alignSelf: 'center' },
  heroCard: { width: '100%' },
  heroSkeleton: { gap: 10 },
  heroRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 16 },
  heroNumbers: { flex: 1, gap: 6 },
  eyebrow: { fontSize: 12, letterSpacing: 0.8 },
  microCopy: { fontSize: 13, lineHeight: 18 },
  heroActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 18 },
  chipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  sectionTitle: { fontSize: 16, marginBottom: 12 },
});
