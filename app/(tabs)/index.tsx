import { useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useNetInfo } from '@react-native-community/netinfo';
import { useRouter } from 'expo-router';
import { BookOpen, BookOpenCheck, CalendarHeart, ChevronRight, Flame, Plus, Receipt, Scale, Sparkles } from 'lucide-react-native';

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
import { useAuthStore } from '@/features/auth/authStore';
import { useBudgets } from '@/features/budgets/api';
import { useCategories } from '@/features/categories/api';
import { AccountBalancesCard } from '@/features/home/AccountBalancesCard';
import { AiQuickLogBar } from '@/features/home/AiQuickLogBar';
import { BalancesSheet } from '@/features/home/BalancesSheet';
import { HomeHeroCard } from '@/features/home/HomeHeroCard';
import { LumaInsightStrip } from '@/features/home/LumaInsightStrip';
import { getActiveStreakCount, useStreakStore } from '@/features/home/streak';
import { TopCategoriesCard } from '@/features/home/TopCategoriesCard';
import {
  dismissBalancePrompt,
  isBalancePromptDismissed,
  useProfile,
} from '@/features/profile/api';
import { useRecurringItems } from '@/features/recurring/api';
import { DueRecurringCard } from '@/features/recurring/DueRecurringCard';
import {
  computeSafeToSpendMetrics,
  computeUnpaidBillsBeforeMonthEnd,
  isRecurringDue,
} from '@/features/recurring/recurringMath';
import { analyzeSharedPaymentScreenshot } from '@/features/share/paymentScreenshotApi';
import {
  flushSharedScreenshotQueue,
  usePendingShareStore,
} from '@/features/share/shareStore';
import { useSummary, useTransactions } from '@/features/transactions/api';
import { QuickAddSheet } from '@/features/transactions/QuickAddSheet';
import { TransactionDetailPane } from '@/features/transactions/TransactionDetailPane';
import { TransactionRow } from '@/features/transactions/TransactionRow';
import { useBreakpoint } from '@/hooks/useBreakpoint';
import {
  getMonthKey,
  getRemainingDaysInMonth,
  getTimeOfDayGreeting,
  shiftMonthKey,
} from '@/lib/utils/date';
import { useTheme } from '@/theme';
import { CURRENCY_MAP, type ExpenseTransaction, type TransactionType } from '@/types/finance';

function HomeTabContent() {
  const { theme } = useTheme();
  const { isTablet } = useBreakpoint();
  const netInfo = useNetInfo();
  const router = useRouter();
  const currentMonth = useMemo(() => getMonthKey(), []);
  const prevMonth = useMemo(() => shiftMonthKey(currentMonth, -1), [currentMonth]);

  const uid = useAuthStore((state) => state.user?.uid);
  const { profile, loading: profileLoading, hasPendingWrites: profileSyncing } = useProfile();
  const { summary, loading: summaryLoading, hasPendingWrites: summarySyncing } =
    useSummary(currentMonth);
  const { summary: prevSummary } = useSummary(prevMonth);
  const { budgets } = useBudgets(currentMonth);
  const { categories } = useCategories();
  const { items: recurringItems } = useRecurringItems();
  const { transactions, loading: txLoading } = useTransactions({ month: currentMonth, pageSize: 5 });
  const queuedScreenshots = usePendingShareStore((state) => state.queuedScreenshots);
  const readyScreenshot = queuedScreenshots.find((q) => q.status === 'ready');
  const pendingScreenshotCount = queuedScreenshots.filter((q) => q.status === 'pending').length;

  useEffect(() => {
    const isOnline = netInfo.isConnected !== false && netInfo.isInternetReachable !== false;
    if (isOnline && categories.length > 0 && pendingScreenshotCount > 0) {
      void flushSharedScreenshotQueue(categories, analyzeSharedPaymentScreenshot);
    }
  }, [categories, netInfo.isConnected, netInfo.isInternetReachable, pendingScreenshotCount]);

  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [quickAddInitialType, setQuickAddInitialType] = useState<TransactionType>('expense');
  const [balancesSheetOpen, setBalancesSheetOpen] = useState(false);
  const [balancesIsInitialPrompt, setBalancesIsInitialPrompt] = useState(false);
  const [selectedTx, setSelectedTx] = useState<ExpenseTransaction | null>(null);
  const promptedBalancesRef = useRef(false);

  useEffect(() => {
    if (
      promptedBalancesRef.current ||
      profileLoading ||
      !uid ||
      !profile ||
      !profile.onboardingDone ||
      profile.balances ||
      profile.balancesSetAt ||
      isBalancePromptDismissed(uid)
    ) {
      return;
    }
    promptedBalancesRef.current = true;
    setBalancesIsInitialPrompt(true);
    setBalancesSheetOpen(true);
  }, [profile, profileLoading, uid]);

  const currency = CURRENCY_MAP[profile?.currency ?? 'INR'];
  const streakSnapshot = useStreakStore((state) => state.snapshot);
  const activeStreak = getActiveStreakCount(streakSnapshot);
  const overallBudget = budgets.find((item) => item.categoryId === 'overall');
  const budgetMinor = overallBudget?.limit ?? profile?.monthlyIncome ?? 0;
  const spentMinor = summary.totalSpent;
  const daysLeft = useMemo(() => getRemainingDaysInMonth(), []);
  const dueRecurring = useMemo(
    () => recurringItems.filter((item) => isRecurringDue(item)),
    [recurringItems]
  );
  const unpaidBillsMinor = useMemo(
    () => computeUnpaidBillsBeforeMonthEnd(recurringItems),
    [recurringItems]
  );
  const safeMetrics = useMemo(
    () =>
      computeSafeToSpendMetrics({
        budgetMinor,
        spentMinor,
        unpaidBillsMinor,
        daysLeft,
        minorMultiplier: currency.minorMultiplier,
      }),
    [budgetMinor, currency.minorMultiplier, daysLeft, spentMinor, unpaidBillsMinor]
  );
  const progress = budgetMinor > 0 ? spentMinor / budgetMinor : 0;
  const greeting = getTimeOfDayGreeting(profile?.name?.split(' ')[0] ?? 'there');
  const recentRows = transactions.slice(0, 5);

  return (
    <View style={[styles.flex, { backgroundColor: theme.colors.bg }]}>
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
          billsExceedRemaining={safeMetrics.billsExceedRemaining}
          budgetMinor={budgetMinor}
          currency={currency}
          daysLeft={daysLeft}
          incomeMinor={summary.totalIncome}
          loading={profileLoading || summaryLoading}
          progress={progress}
          safeDailyMajor={safeMetrics.safeDailyMajor}
          shortfallMinor={safeMetrics.shortfallMinor}
          spentMinor={spentMinor}
          unpaidBillsMinor={unpaidBillsMinor}
        />

        {!profileLoading ? (
          <AccountBalancesCard
            balances={profile?.balances}
            currency={currency}
            onEditBalances={() => {
              setBalancesIsInitialPrompt(false);
              setBalancesSheetOpen(true);
            }}
            onMoveMoney={() => {
              setQuickAddInitialType('transfer');
              setQuickAddOpen(true);
            }}
          />
        ) : null}

        <DueRecurringCard
          categories={categories}
          currency={currency}
          items={dueRecurring}
        />

        {readyScreenshot || pendingScreenshotCount > 0 ? (
          <PressableScale
            accessibilityLabel="Review queued payment screenshot"
            onPress={() => {
              const target = readyScreenshot ?? queuedScreenshots[0];
              if (target) {
                usePendingShareStore.getState().setPendingImage(target.image);
                router.push('/share-preview');
              }
            }}
            style={[
              styles.toolCard,
              {
                backgroundColor: theme.colors.aiSurface,
                borderColor: theme.colors.aiBorder,
                borderRadius: theme.radius.card,
              },
            ]}
          >
            <Sparkles size={17} color={theme.colors.aiText} strokeWidth={1.85} />
            <View style={styles.toolMeta}>
              <Text
                style={[
                  styles.toolTitle,
                  { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold },
                ]}
              >
                {readyScreenshot
                  ? 'Shared payment screenshot ready to review'
                  : `${pendingScreenshotCount} payment screenshot queued offline`}
              </Text>
              <Text
                style={[
                  styles.toolSub,
                  { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
                ]}
              >
                {readyScreenshot ? 'Tap to review & save' : 'Will analyze automatically when back online'}
              </Text>
            </View>
            <ChevronRight size={16} color={theme.colors.textSecondary} strokeWidth={1.75} />
          </PressableScale>
        ) : null}

        <AiQuickLogBar
          categories={categories}
          currency={currency}
          onPressScan={() => router.push('/scan')}
        />

        <View style={styles.toolsRow}>
          <PressableScale
            accessibilityLabel="Open Should I buy this"
            containerStyle={styles.toolCardWrap}
            onPress={() => router.push('/purchase-check')}
            style={[
              styles.toolCard,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
                borderRadius: theme.radius.card,
              },
            ]}
          >
            <Scale size={17} color={theme.colors.primary} strokeWidth={1.75} />
            <View style={styles.toolMeta}>
              <Text
                numberOfLines={1}
                style={[styles.toolTitle, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold }]}
              >
                Should I buy this?
              </Text>
              <Text
                numberOfLines={1}
                style={[styles.toolSub, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular }]}
              >
                Check affordability
              </Text>
            </View>
          </PressableScale>

          <PressableScale
            accessibilityLabel="Open Season Planner"
            containerStyle={styles.toolCardWrap}
            onPress={() => router.push('/season-planner')}
            style={[
              styles.toolCard,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
                borderRadius: theme.radius.card,
              },
            ]}
          >
            <CalendarHeart size={17} color={theme.colors.primary} strokeWidth={1.75} />
            <View style={styles.toolMeta}>
              <Text
                numberOfLines={1}
                style={[styles.toolTitle, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold }]}
              >
                Season Planner
              </Text>
              <Text
                numberOfLines={1}
                style={[styles.toolSub, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular }]}
              >
                Save weekly for events
              </Text>
            </View>
          </PressableScale>

          <PressableScale
            accessibilityLabel="Open Udhaar Book"
            containerStyle={styles.toolCardWrap}
            onPress={() => router.push('/udhaar')}
            style={[
              styles.toolCard,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
                borderRadius: theme.radius.card,
              },
            ]}
          >
            <BookOpenCheck size={17} color={theme.colors.primary} strokeWidth={1.75} />
            <View style={styles.toolMeta}>
              <Text
                numberOfLines={1}
                style={[styles.toolTitle, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold }]}
              >
                Udhaar Book
              </Text>
              <Text
                numberOfLines={1}
                style={[styles.toolSub, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular }]}
              >
                Lent &amp; borrowed
              </Text>
            </View>
          </PressableScale>

          <PressableScale
            accessibilityLabel="Open My Price Book"
            containerStyle={styles.toolCardWrap}
            onPress={() => router.push('/price-book')}
            style={[
              styles.toolCard,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
                borderRadius: theme.radius.card,
              },
            ]}
          >
            <BookOpen size={17} color={theme.colors.primary} strokeWidth={1.75} />
            <View style={styles.toolMeta}>
              <Text
                numberOfLines={1}
                style={[styles.toolTitle, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold }]}
              >
                Price Book
              </Text>
              <Text
                numberOfLines={1}
                style={[styles.toolSub, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular }]}
              >
                Track item prices
              </Text>
            </View>
          </PressableScale>
        </View>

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
          <View style={[styles.gridCol, isTablet ? styles.tabletGridCol : undefined]}>
            <TopCategoriesCard
              budgets={budgets}
              byCategory={summary.byCategory}
              categories={categories}
              currency={currency}
              loading={summaryLoading}
            />
          </View>

          <View style={[styles.gridCol, isTablet ? styles.tabletGridCol : undefined]}>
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
                  onAction={() => {
                    setQuickAddInitialType('expense');
                    setQuickAddOpen(true);
                  }}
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
          onPress={() => {
            setQuickAddInitialType('expense');
            setQuickAddOpen(true);
          }}
          style={[
            styles.fab,
            { backgroundColor: theme.colors.primary },
            !theme.isDark ? theme.shadows.subtleCard : undefined,
          ]}
        >
          <Plus size={25} color={theme.colors.onPrimary} strokeWidth={2.2} />
        </PressableScale>
      </View>

      <QuickAddSheet
        categories={categories}
        currency={currency}
        initialType={quickAddInitialType}
        onClose={() => setQuickAddOpen(false)}
        visible={quickAddOpen}
      />

      <BalancesSheet
        currency={currency}
        existingSetAt={profile?.balancesSetAt}
        initialBalances={profile?.balances}
        isInitialPrompt={balancesIsInitialPrompt}
        onClose={() => setBalancesSheetOpen(false)}
        onSkipped={() => {
          if (uid) dismissBalancePrompt(uid);
        }}
        visible={balancesSheetOpen}
      />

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
  scrollContent: { padding: 16, gap: 16, paddingBottom: 112 },
  tabletScroll: { paddingHorizontal: 28, maxWidth: 1080, width: '100%', alignSelf: 'center' },
  skeletonCol: { padding: 14, gap: 10 },
  grid: { gap: 16 },
  tabletGrid: { flexDirection: 'row', alignItems: 'flex-start' },
  gridCol: { minWidth: 0 },
  tabletGridCol: { flex: 1, minWidth: 0 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8, paddingHorizontal: 2 },
  sectionTitle: { fontSize: 16 },
  seeAllBtn: { flexDirection: 'row', alignItems: 'center', gap: 2, minHeight: 48, justifyContent: 'center' },
  fabWrap: { position: 'absolute', right: 20, bottom: 20 },
  fab: { width: 56, height: 56, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  streakPill: { flexDirection: 'row', alignItems: 'center', gap: 4, borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 },
  streakText: { fontSize: 12, fontVariant: ['tabular-nums'] },
  toolsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  toolCardWrap: { flexGrow: 1, flexBasis: '46%', minWidth: 136 },
  toolCard: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  toolMeta: { flex: 1, minWidth: 0, gap: 1 },
  toolTitle: { fontSize: 13 },
  toolSub: { fontSize: 11 },
});
