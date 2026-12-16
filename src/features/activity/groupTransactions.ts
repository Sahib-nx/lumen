import { formatDayLabel, getDayKey } from '@/lib/utils/date';
import type { Category, ExpenseTransaction } from '@/types/finance';

export interface ActivityHeaderItem {
  kind: 'header';
  id: string;
  dayKey: string;
  label: string;
  totalExpenseMinor: number;
  totalIncomeMinor: number;
}

export interface ActivityTxItem {
  kind: 'tx';
  id: string;
  transaction: ExpenseTransaction;
}

export type ActivityFeedItem = ActivityHeaderItem | ActivityTxItem;

export interface GroupedActivityResult {
  items: ActivityFeedItem[];
  stickyHeaderIndices: number[];
}

/**
 * Filters transactions by search query (merchant, note, or category name)
 * and groups them by day with sticky header indices and daily totals.
 */
export function buildActivityFeed(
  transactions: ExpenseTransaction[],
  categoriesById: Map<string, Category>,
  searchQuery: string,
  now: Date = new Date()
): GroupedActivityResult {
  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filtered =
    normalizedQuery.length === 0
      ? transactions
      : transactions.filter((tx) => {
          const catName = categoriesById.get(tx.categoryId)?.name ?? '';
          return (
            tx.merchant.toLowerCase().includes(normalizedQuery) ||
            tx.note.toLowerCase().includes(normalizedQuery) ||
            catName.toLowerCase().includes(normalizedQuery)
          );
        });

  const items: ActivityFeedItem[] = [];
  const stickyHeaderIndices: number[] = [];

  let currentHeader: ActivityHeaderItem | null = null;

  for (const tx of filtered) {
    const dayKey = getDayKey(tx.date.toDate());
    if (!currentHeader || currentHeader.dayKey !== dayKey) {
      currentHeader = {
        kind: 'header',
        id: `header-${dayKey}`,
        dayKey,
        label: formatDayLabel(dayKey, now),
        totalExpenseMinor: 0,
        totalIncomeMinor: 0,
      };
      stickyHeaderIndices.push(items.length);
      items.push(currentHeader);
    }

    if (tx.type === 'income') {
      currentHeader.totalIncomeMinor += tx.amount;
    } else if (tx.type === 'expense') {
      currentHeader.totalExpenseMinor += tx.amount;
    }

    items.push({
      kind: 'tx',
      id: tx.id,
      transaction: tx,
    });
  }

  return { items, stickyHeaderIndices };
}

export function resolveRangePresetBounds(
  preset: 'month' | '7d' | '14d',
  now: Date = new Date()
): { startDate?: Date; endDate?: Date } {
  if (preset === 'month') {
    return {};
  }
  const days = preset === '7d' ? 7 : 14;
  return {
    startDate: new Date(now.getFullYear(), now.getMonth(), now.getDate() - days + 1, 0, 0, 0, 0),
    endDate: new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0),
  };
}
