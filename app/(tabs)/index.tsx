import { useState, useMemo } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { ChevronRight, Plus, Receipt } from 'lucide-react-native';

import {
  BottomSheet,
  Card,
  EmptyState,
  ErrorBoundary,
  GlassHeader,
  OfflinePill,
  PressableScale,
  Skeleton,
  SyncingDot,
} from '@/components';
import { useBudgets } from '@/features/budgets/api';
import { useCategories } from '@/features/categories/api';
import { AiQuickLogBar } from '@/features/home/AiQuickLogBar';
import { HomeHeroCard } from '@/features/home/HomeHeroCard';
import { TopCategoriesCard } from '@/features/home/TopCategoriesCard';
import { useProfile } from '@/features/profile/api';
import { useSummary, useTransactions } from '@/features/transactions/api';
import { QuickAddSheet } from '@/features/transactions/QuickAddSheet';
import { TransactionDetailPane } from '@/features/transactions/TransactionDetailPane';
import { TransactionRow } from '@/features/transactions/TransactionRow';
import { useBreakpoint } from '@/hooks/useBreakpoint';
import {
  fromMinorUnits,
  getMonthKey,
  getRemainingDaysInMonth,
  getTimeOfDayGreeting,
} from '@/lib/utils/date';
import { useTheme } from '@/theme';
import { CURRENCY_MAP, type ExpenseTransaction } from '@/types/finance';

function HomeTabContent() {
  const { theme } = useTheme();
  const { isTablet } = useBreakpoint();
  const router = useRouter();
  const currentMonth = useMemo(() => getMonthKey(), []);

  const { profile, loading: profileLoading, hasPendingWrites: profileSyncing } = useProfile();
  const { summary, loading: summaryLoading, hasPendingWrites: summarySyncing } =
    useSummary(currentMonth);
  const { budgets } = useBudgets(currentMonth);
  const { categories } = useCategories();
  const { transactions, loading: txLoading } = useTransactions({ month: currentMonth, pageSize: 5 });

  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [selectedTx, setSelectedTx] = useState<ExpenseTransaction | null>(null);

  const currency = CURRENCY_MAP[profile?.currency ?? 'INR'];
  const overallBudget = budgets.find((item) => item.categoryId === 'overall');
  const budgetMinor = overallBudget?.limit ?? profile?.monthlyIncome ?? 0;
  const spentMinor = summary.totalSpent;
  const leftMinor = Math.max(0, budgetMinor - spentMinor);
  const daysLeft = useMemo(() => getRemainingDaysInMonth(), []);
  const safeDailyMajor = Math.round(fromMinorUnits(leftMinor, currency.minorMultiplier) / daysLeft);
  const progress = budgetMinor > 0 ? spentMinor / budgetMinor : 0;
  const greeting = getTimeOfDayGreeting(profile?.name?.split(' ')[0] ?? 'there');

  return (
    <View style={styles.flex}>
      <GlassHeader
        rightAction={<SyncingDot visible={profileSyncing || summarySyncing} />}
        subtitle={greeting}
        title="Lumen"
      />
      <OfflinePill />

      <ScrollView
        contentContainerStyle={[styles.scrollContent, isTablet ? styles.tabletScroll : undefined]}
        showsVerticalScrollIndicator={false}
      >
        <HomeHeroCard
          budgetMinor={budgetMinor}
          currency={currency}
          daysLeft={daysLeft}
          leftMinor={leftMinor}
          loading={profileLoading || summaryLoading}
          progress={progress}
          safeDailyMajor={safeDailyMajor}
          spentMinor={spentMinor}
        />

        <AiQuickLogBar
          categories={categories}
          currency={currency}
          onPressScan={() => router.push('/scan')}
        />

        <View style={[styles.grid, isTablet ? styles.tabletGrid : undefined]}>
          <View style={styles.gridCol}>
            <TopCategoriesCard
              byCategory={summary.byCategory}
              categories={categories}
              currency={currency}
              loading={summaryLoading}
            />
          </View>

          <View style={styles.gridCol}>
            <Card>
              <View style={styles.sectionHeader}>
                <Text style={[styles.sectionTitle, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold }]}>
                  Recent Activity
                </Text>
                <PressableScale onPress={() => router.navigate('/(tabs)/activity')} style={styles.seeAllBtn}>
                  <Text style={{ color: theme.colors.accent, fontFamily: theme.fontFamilies.uiSemiBold, fontSize: 13 }}>
                    See all
                  </Text>
                  <ChevronRight size={15} color={theme.colors.accent} strokeWidth={1.75} />
                </PressableScale>
              </View>

              {txLoading ? (
                <View style={styles.skeletonCol}>
                  {[0, 1, 2].map((idx) => (
                    <Skeleton key={idx} borderRadius={16} height={64} />
                  ))}
                </View>
              ) : transactions.length === 0 ? (
                <EmptyState
                  actionLabel="Add First Expense"
                  icon={<Receipt size={22} color={theme.colors.accent} strokeWidth={1.75} />}
                  message="No transactions yet this month. Tap + to log in seconds."
                  onAction={() => setQuickAddOpen(true)}
                />
              ) : (
                transactions.slice(0, 5).map((tx) => (
                  <TransactionRow
                    key={tx.id}
                    category={categories.find((c) => c.id === tx.categoryId)}
                    currency={currency}
                    onPress={setSelectedTx}
                    transaction={tx}
                  />
                ))
              )}
            </Card>
          </View>
        </View>
      </ScrollView>

      <View pointerEvents="box-none" style={styles.fabWrap}>
        <PressableScale
          accessibilityLabel="Quick add transaction"
          onPress={() => setQuickAddOpen(true)}
          style={[styles.fab, theme.shadows.primaryGlow]}
        >
          <LinearGradient
            colors={[theme.colors.gradient[0], theme.colors.gradient[1]]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.fabGradient}
          >
            <Plus size={26} color="#F5F7FF" strokeWidth={2} />
          </LinearGradient>
        </PressableScale>
      </View>

      <QuickAddSheet categories={categories} currency={currency} onClose={() => setQuickAddOpen(false)} visible={quickAddOpen} />

      <BottomSheet onClose={() => setSelectedTx(null)} title="Transaction Detail" visible={Boolean(selectedTx)}>
        <TransactionDetailPane
          categories={categories}
          currency={currency}
          onDeleted={() => setSelectedTx(null)}
          onSaved={() => setSelectedTx(null)}
          transaction={selectedTx}
        />
      </BottomSheet>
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
  scrollContent: { padding: 16, gap: 16, paddingBottom: 96 },
  tabletScroll: { paddingHorizontal: 28, maxWidth: 1080, width: '100%', alignSelf: 'center' },
  skeletonCol: { gap: 10 },
  grid: { gap: 16 },
  tabletGrid: { flexDirection: 'row', alignItems: 'flex-start' },
  gridCol: { flex: 1 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  sectionTitle: { fontSize: 16 },
  seeAllBtn: { flexDirection: 'row', alignItems: 'center', gap: 2, minHeight: 48, justifyContent: 'center' },
  fabWrap: { position: 'absolute', right: 20, bottom: 20 },
  fab: { width: 60, height: 60, borderRadius: 999, overflow: 'hidden' },
  fabGradient: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
