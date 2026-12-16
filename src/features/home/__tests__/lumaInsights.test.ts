import { buildLumaInsights } from '@/features/home/lumaInsights';
import { CURRENCY_MAP, type Category, type MonthlySummary } from '@/types/finance';

const CATEGORIES: Category[] = [
  { id: 'food', name: 'Food & Dining', emoji: '🍔', color: '#0F5C55', isDefault: true },
  { id: 'transport', name: 'Transport', emoji: '🚕', color: '#3A7D76', isDefault: true },
];

describe('buildLumaInsights', () => {
  const inr = CURRENCY_MAP.INR;
  const fixedNow = new Date(2026, 11, 20, 12, 0, 0);

  test('prompts new users cleanly when spending is zero', () => {
    const empty: MonthlySummary = { id: '2026-12', totalSpent: 0, totalIncome: 0, byCategory: {}, hasPendingWrites: false };
    const result = buildLumaInsights({
      currentSummary: empty,
      prevSummary: empty,
      budgets: [],
      categories: CATEGORIES,
      currency: inr,
      budgetMinor: 1000000,
      now: fixedNow,
    });
    expect(result[0]?.id).toBe('seed-log');
  });

  test('detects category month-over-month spike and over-budget warning', () => {
    const current: MonthlySummary = {
      id: '2026-12',
      totalSpent: 1500000,
      totalIncome: 5000000,
      byCategory: { food: 900000, transport: 600000 },
      hasPendingWrites: false,
    };
    const prev: MonthlySummary = {
      id: '2026-11',
      totalSpent: 1000000,
      totalIncome: 5000000,
      byCategory: { food: 600000, transport: 400000 },
      hasPendingWrites: false,
    };

    const result = buildLumaInsights({
      currentSummary: current,
      prevSummary: prev,
      budgets: [],
      categories: CATEGORIES,
      currency: inr,
      budgetMinor: 1200000,
      now: fixedNow,
    });

    expect(result.some((item) => item.id === 'category-spike' && item.observation.includes('50% more'))).toBe(true);
    expect(result.some((item) => item.id === 'over-budget')).toBe(true);
  });
});
