import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ChevronRight, Flame, Plus, Receipt } from 'lucide-react-native';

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
import { LumaInsightStrip } from '@/features/home/LumaInsightStrip';
import { getActiveStreakCount, useStreakStore } from '@/features/home/streak';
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
  shiftMonthKey,
} from '@/lib/utils/date';
import { useTheme } from '@/theme';
import { CURRENCY_MAP, type ExpenseTransaction } from '@/types/finance';

function HomeTabContent() {
  const { theme } = useTheme();
  const { isTablet } = useBreakpoint();
  const router = useRouter();
  const currentMonth = useMemo(() => getMonthKey(), []);
  const prevMonth = useMemo(() => shiftMonthKey(currentMonth, -1), [currentMonth]);

  const { profile, loading: profileLoading, hasPendingWrites: profileSyncing } = useProfile();
  const { summary, loading: summaryLoading, hasPendingWrites: summarySyncing } =
    useSummary(currentMonth);
  const { summary: prevSummary } = useSummary(prevMonth);
  const { budgets } = useBudgets(currentMonth);
  const { categories } = useCategories();
  const { transactions, loading: txLoading } = useTransactions({ month: currentMonth, pageSize: 5 });

  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [selectedTx, setSelectedTx] = useState<ExpenseTransaction | null>(null);

  const currency = CURRENCY_MAP[profile?.currency ?? 'INR'];
  const streakSnapshot = useStreakStore((state) => state.snapshot);
  const activeStreak = getActiveStreakCount(streakSnapshot);
  const overallBudget = budgets.find((item) => item.categoryId === 'overall');
  const budgetMinor = overallBudget?.limit ?? profile?.monthlyIncome ?? 0;
  const spentMinor = summary.totalSpent;
  const leftMinor = Math.max(0, budgetMinor - spentMinor);
  const daysLeft = useMemo(() => getRemainingDaysInMonth(), []);
  const safeDailyMajor = Math.round(fromMinorUnits(leftMinor, currency.minorMultiplier) / daysLeft);
  const progress = budgetMinor > 0 ? spentMinor / budgetMinor : 0;
  const greeting = getTimeOfDayGreeting(profile?.name?.split(' ')[0] ?? 'there');
  const recentRows = transactions.slice(0, 5);

  return (
    <View style={styles.flex}>
      <GlassHeader
        rightAction={
          <View style={styles.headerRight}>
            {activeStreak > 0 ? (
              <View
                style={[
                  styles.streakPill,
                  {
                    backgroundColor: theme.colors.primarySoft,
                    borderColor: theme.colors.border,
                  },
                ]}
              >
                <Flame color={theme.colors.primary} size={14} strokeWidth={1.75} />
                <Text
                  style={[
                    styles.streakText,
                    { color: theme.colors.primary, fontFamily: theme.fontFamilies.uiBold },
                  ]}
                >
                  {activeStreak}d
                </Text>
              </View>
            ) : null}
            <SyncingDot visible={profileSyncing || summarySyncing} />
          </View>
        }
        subtitle={greeting}
        title="Overview"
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
          incomeMinor={summary.totalIncome}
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

        {!summaryLoading ? (
          <LumaInsightStrip
            budgetMinor={budgetMinor}
            budgets={budgets}
            categories={categories}
            currency={currency}
            currentSummary={summary}
            onAskLuma={() => router.navigate('/(tabs)/insights')}
            prevSummary={prevSummary}
          />
        ) : null}

        <View style={[styles.grid, isTablet ? styles.tabletGrid : undefined]}>
          <View style={styles.gridCol}>
            <TopCategoriesCard
              budgets={budgets}
              byCategory={summary.byCategory}
              categories={categories}
              currency={currency}
              loading={summaryLoading}
            />
          </View>

          <View style={styles.gridCol}>
            <View style={styles.sectionHeader}>
              <Text style={[styles.sectionTitle, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiBold }]}>
                Recent Transactions
              </Text>
              <PressableScale onPress={() => router.navigate('/(tabs)/activity')} style={styles.seeAllBtn}>
                <Text style={{ color: theme.colors.primary, fontFamily: theme.fontFamilies.uiSemiBold, fontSize: 13 }}>
                  See all
                </Text>
                <ChevronRight size={15} color={theme.colors.primary} strokeWidth={1.75} />
              </PressableScale>
            </View>

            <Card padded={false}>
              {txLoading ? (
                <View style={styles.skeletonCol}>
                  {[0, 1, 2].map((idx) => (
                    <Skeleton key={idx} borderRadius={10} height={58} />
                  ))}
                </View>
              ) : recentRows.length === 0 ? (
                <EmptyState
                  actionLabel="Add First Expense"
                  icon={<Receipt size={22} color={theme.colors.primary} strokeWidth={1.75} />}
                  message="No transactions yet this month. Tap + to log in seconds."
                  onAction={() => setQuickAddOpen(true)}
                />
              ) : (
                recentRows.map((tx, idx) => (
                  <TransactionRow
                    key={tx.id}
                    category={categories.find((c) => c.id === tx.categoryId)}
                    currency={currency}
                    onPress={setSelectedTx}
                    showDivider={idx < recentRows.length - 1}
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
          style={[
            styles.fab,
            { backgroundColor: theme.colors.primary },
            !theme.isDark ? theme.shadows.subtleCard : undefined,
          ]}
        >
          <Plus size={25} color={theme.colors.onPrimary} strokeWidth={2.2} />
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
  skeletonCol: { padding: 14, gap: 10 },
  grid: { gap: 16 },
  tabletGrid: { flexDirection: 'row', alignItems: 'flex-start' },
  gridCol: { flex: 1 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8, paddingHorizontal: 2 },
  sectionTitle: { fontSize: 16 },
  seeAllBtn: { flexDirection: 'row', alignItems: 'center', gap: 2, minHeight: 48, justifyContent: 'center' },
  fabWrap: { position: 'absolute', right: 20, bottom: 20 },
  fab: { width: 56, height: 56, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  streakPill: { flexDirection: 'row', alignItems: 'center', gap: 4, borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 },
  streakText: { fontSize: 12, fontVariant: ['tabular-nums'] },
});
