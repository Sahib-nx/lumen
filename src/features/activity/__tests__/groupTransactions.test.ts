import { buildActivityFeed } from '../groupTransactions';
import type { Category, ExpenseTransaction } from '@/types/finance';

function makeFakeTimestamp(date: Date) {
  return {
    toDate: () => date,
    seconds: Math.floor(date.getTime() / 1000),
    nanoseconds: 0,
  } as unknown as ExpenseTransaction['date'];
}

function makeTx(
  id: string,
  date: Date,
  amount: number,
  type: 'expense' | 'income',
  categoryId: string,
  merchant: string
): ExpenseTransaction {
  const ts = makeFakeTimestamp(date);
  return {
    id,
    amount,
    type,
    categoryId,
    merchant,
    note: '',
    date: ts,
    source: 'manual',
    createdAt: ts,
    updatedAt: ts,
    hasPendingWrites: false,
  };
}

describe('buildActivityFeed', () => {
  const categories = new Map<string, Category>([
    ['food', { id: 'food', name: 'Food & Dining', emoji: '🍔', color: '#FBBF24', isDefault: true }],
    ['income', { id: 'income', name: 'Income', emoji: '💼', color: '#34D399', isDefault: true }],
  ]);

  const now = new Date(2026, 11, 16, 18, 0);
  const txs = [
    makeTx('1', new Date(2026, 11, 16, 12, 0), 24000, 'expense', 'food', 'Blue Tokai'),
    makeTx('2', new Date(2026, 11, 16, 9, 0), 500000, 'income', 'income', 'Freelance'),
    makeTx('3', new Date(2026, 11, 15, 20, 0), 18000, 'expense', 'food', 'Swiggy'),
  ];

  it('groups transactions by day with sticky header indices and daily totals', () => {
    const result = buildActivityFeed(txs, categories, '', now);
    expect(result.stickyHeaderIndices).toEqual([0, 3]);
    expect(result.items[0]).toMatchObject({
      kind: 'header',
      label: 'Today',
      totalExpenseMinor: 24000,
      totalIncomeMinor: 500000,
    });
    expect(result.items[3]).toMatchObject({
      kind: 'header',
      label: 'Yesterday',
      totalExpenseMinor: 18000,
      totalIncomeMinor: 0,
    });
  });

  it('filters by merchant or category name', () => {
    const result = buildActivityFeed(txs, categories, 'swiggy', now);
    expect(result.items).toHaveLength(2);
    expect(result.items[1]).toMatchObject({ kind: 'tx', id: '3' });
  });
});
