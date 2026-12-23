import { useCallback, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { FlashList, type ListRenderItem } from '@shopify/flash-list';
import { Plus, Receipt } from 'lucide-react-native';

import { BottomSheet, Card, EmptyState, GlassHeader, OfflinePill, PressableScale, Skeleton, SyncingDot } from '@/components';
import { ActivityFilterSheet, type ActivityFilterState } from '@/features/activity/ActivityFilterSheet';
import { ActivitySearchRow } from '@/features/activity/ActivitySearchRow';
import { DayStickyHeader } from '@/features/activity/DayStickyHeader';
import { buildActivityFeed, resolveRangePresetBounds, type ActivityFeedItem } from '@/features/activity/groupTransactions';
import { useCategories } from '@/features/categories/api';
import { useProfile } from '@/features/profile/api';
import { deleteTransaction, restoreTransaction, useTransactions } from '@/features/transactions/api';
import { QuickAddSheet } from '@/features/transactions/QuickAddSheet';
import { TransactionDetailPane } from '@/features/transactions/TransactionDetailPane';
import { TransactionRow } from '@/features/transactions/TransactionRow';
import { useBreakpoint } from '@/hooks/useBreakpoint';
import { showToast } from '@/lib/toastStore';
import { getMonthKey } from '@/lib/utils/date';
import { useTheme } from '@/theme';
import { CURRENCY_MAP, type Category, type ExpenseTransaction } from '@/types/finance';

function keyExtractor(item: ActivityFeedItem): string {
  return item.id;
}

function getItemType(item: ActivityFeedItem): string {
  return item.kind;
}

export default function ActivityScreen() {
  const { theme } = useTheme();
  const { isTablet } = useBreakpoint();
  const { profile } = useProfile();
  const { categories } = useCategories();
  const currency = CURRENCY_MAP[profile?.currency ?? 'INR'];

  const [searchQuery, setSearchQuery] = useState('');
  const [filterOpen, setFilterOpen] = useState(false);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [selectedTx, setSelectedTx] = useState<ExpenseTransaction | null>(null);
  const [filters, setFilters] = useState<ActivityFilterState>({
    month: getMonthKey(),
    rangePreset: 'month',
    type: 'all',
  });

  const dateRange = useMemo(() => resolveRangePresetBounds(filters.rangePreset), [filters.rangePreset]);

  const { transactions, loading, loadingMore, hasPendingWrites, loadMore } = useTransactions({
    month: filters.month,
    categoryId: filters.categoryId,
    type: filters.type,
    startDate: dateRange.startDate,
    endDate: dateRange.endDate,
    pageSize: 30,
  });

  const categoriesById = useMemo(() => {
    const map = new Map<string, Category>();
    categories.forEach((c) => map.set(c.id, c));
    return map;
  }, [categories]);

  const { items, stickyHeaderIndices } = useMemo(
    () => buildActivityFeed(transactions, categoriesById, searchQuery),
    [categoriesById, searchQuery, transactions]
  );

  const handleDeleteTx = useCallback(async (tx: ExpenseTransaction) => {
    try {
      const status = await deleteTransaction(tx);
      setSelectedTx((prev) => (prev?.id === tx.id ? null : prev));
      showToast({
        message:
          status === 'queued'
            ? `Queued delete for ${tx.merchant || 'transaction'}`
            : `Deleted ${tx.merchant || 'transaction'}`,
        variant: status === 'queued' ? 'info' : 'danger',
        actionLabel: 'Undo',
        onAction: () => {
          void restoreTransaction(tx).catch((err: unknown) => {
            showToast({
              message: err instanceof Error ? err.message : 'Could not restore transaction.',
              variant: 'danger',
            });
          });
        },
      });
    } catch (error: unknown) {
      showToast({
        message:
          error instanceof Error
            ? error.message
            : 'Could not delete transaction. Please try again.',
        variant: 'danger',
      });
    }
  }, []);

  const renderItem: ListRenderItem<ActivityFeedItem> = useCallback(
    ({ item }) => {
      if (item.kind === 'header') {
        return (
          <DayStickyHeader
            currency={currency}
            label={item.label}
            totalExpenseMinor={item.totalExpenseMinor}
            totalIncomeMinor={item.totalIncomeMinor}
          />
        );
      }
      return (
        <TransactionRow
          category={categoriesById.get(item.transaction.categoryId)}
          currency={currency}
          onDelete={handleDeleteTx}
          onPress={setSelectedTx}
          selected={selectedTx?.id === item.transaction.id}
          transaction={item.transaction}
        />
      );
    },
    [categoriesById, currency, handleDeleteTx, selectedTx?.id]
  );

  const hasActiveFilter = filters.type !== 'all' || Boolean(filters.categoryId) || filters.rangePreset !== 'month';

  return (
    <View style={[styles.flex, { backgroundColor: theme.colors.bg }]}>
      <GlassHeader
        rightAction={
          <View style={styles.headerRight}>
            <SyncingDot visible={hasPendingWrites} />
            <PressableScale
              accessibilityLabel="Add expense"
              onPress={() => setQuickAddOpen(true)}
              style={[styles.iconBtn, { backgroundColor: theme.colors.surfaceSecondary, borderColor: theme.colors.border }]}
            >
              <Plus size={18} color={theme.colors.primary} strokeWidth={2} />
            </PressableScale>
          </View>
        }
        subtitle={`${transactions.length} loaded · Swipe left to delete`}
        title="Activity"
      />
      <OfflinePill />

      <View style={[styles.body, isTablet ? styles.tabletBody : undefined]}>
        <View style={styles.listPane}>
          <ActivitySearchRow
            hasActiveFilter={hasActiveFilter}
            onChangeSearch={setSearchQuery}
            onOpenFilter={() => setFilterOpen(true)}
            searchQuery={searchQuery}
          />

          {loading ? (
            <View style={styles.skeletonList}>
              {[0, 1, 2, 3, 4].map((idx) => (
                <Skeleton key={idx} borderRadius={16} height={68} />
              ))}
            </View>
          ) : (
            <FlashList
              contentContainerStyle={styles.listContent}
              data={items}
              extraData={selectedTx?.id}
              getItemType={getItemType}
              keyExtractor={keyExtractor}
              ListEmptyComponent={
                <EmptyState
                  actionLabel="Log Expense"
                  icon={<Receipt size={22} color={theme.colors.primary} strokeWidth={1.75} />}
                  message="No matching transactions found for these filters."
                  onAction={() => setQuickAddOpen(true)}
                />
              }
              ListFooterComponent={loadingMore ? <Skeleton borderRadius={16} height={60} style={styles.footerSkeleton} /> : null}
              onEndReached={loadMore}
              onEndReachedThreshold={0.5}
              renderItem={renderItem}
              showsVerticalScrollIndicator={false}
              stickyHeaderIndices={stickyHeaderIndices}
            />
          )}
        </View>

        {isTablet ? (
          <Card style={styles.detailPane} variant="elevated">
            <TransactionDetailPane
              categories={categories}
              currency={currency}
              onDeleted={() => setSelectedTx(null)}
              transaction={selectedTx}
            />
          </Card>
        ) : null}
      </View>

      <ActivityFilterSheet
        categories={categories}
        filters={filters}
        onChangeFilters={setFilters}
        onClose={() => setFilterOpen(false)}
        visible={filterOpen}
      />

      <QuickAddSheet categories={categories} currency={currency} onClose={() => setQuickAddOpen(false)} visible={quickAddOpen} />

      {!isTablet ? (
        <BottomSheet onClose={() => setSelectedTx(null)} title="Transaction Detail" visible={Boolean(selectedTx)}>
          <TransactionDetailPane
            categories={categories}
            currency={currency}
            onDeleted={() => setSelectedTx(null)}
            onSaved={() => setSelectedTx(null)}
            transaction={selectedTx}
          />
        </BottomSheet>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  iconBtn: { width: 48, height: 48, borderRadius: 999, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  body: { flex: 1, paddingHorizontal: 16, paddingTop: 12 },
  tabletBody: { flexDirection: 'row', gap: 16, paddingHorizontal: 24 },
  listPane: { flex: 1.15, gap: 12 },
  detailPane: { flex: 0.85, marginBottom: 16 },
  skeletonList: { gap: 10 },
  listContent: { paddingBottom: 32 },
  footerSkeleton: { marginTop: 8 },
});
