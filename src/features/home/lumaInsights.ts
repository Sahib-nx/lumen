import { formatCurrencyAmount, getRemainingDaysInMonth } from '@/lib/utils/date';
import type { Budget, Category, CurrencyMeta, MonthlySummary } from '@/types/finance';

export interface LumaInsightItem {
  id: string;
  observation: string;
  whyItMatters: string;
  action: string;
}

export function buildLumaInsights(params: {
  currentSummary: MonthlySummary;
  prevSummary: MonthlySummary;
  budgets: readonly Budget[];
  categories: readonly Category[];
  currency: CurrencyMeta;
  budgetMinor: number;
  now?: Date;
  daysLeftInCycle?: number;
}): LumaInsightItem[] {
  const { currentSummary, prevSummary, categories, currency, budgetMinor } = params;
  const now = params.now ?? new Date();
  const daysLeft = params.daysLeftInCycle ?? getRemainingDaysInMonth(now);
  const insights: LumaInsightItem[] = [];

  if (currentSummary.totalSpent <= 0) {
    return [
      {
        id: 'seed-log',
        observation: 'No spending activity has been recorded yet this month.',
        whyItMatters: 'Luma needs a few transactions to benchmark your category pace and daily allowance.',
        action: 'Log your next coffee, commute, or meal above by text, voice, or receipt photo.',
      },
    ];
  }

  const catEntries = Object.entries(currentSummary.byCategory)
    .filter(([, amt]) => amt > 0)
    .sort((a, b) => b[1] - a[1]);

  let topSpike: { name: string; current: number; prev: number; pct: number } | null = null;
  for (const [catId, curAmt] of catEntries) {
    const prevAmt = prevSummary.byCategory[catId] ?? 0;
    if (prevAmt > 0 && curAmt > prevAmt) {
      const pct = Math.round(((curAmt - prevAmt) / prevAmt) * 100);
      if (pct >= 12 && (!topSpike || pct > topSpike.pct)) {
        const catName = categories.find((c) => c.id === catId)?.name ?? catId;
        topSpike = { name: catName, current: curAmt, prev: prevAmt, pct };
      }
    }
  }

  if (topSpike) {
    const trimMinor = Math.max(currency.minorMultiplier * 100, Math.round((topSpike.current - topSpike.prev) * 0.5));
    insights.push({
      id: 'category-spike',
      observation: `You spent ${topSpike.pct}% more on ${topSpike.name} this month (${formatCurrencyAmount(topSpike.current, currency.symbol, currency.minorMultiplier)} vs ${formatCurrencyAmount(topSpike.prev, currency.symbol, currency.minorMultiplier)}).`,
      whyItMatters: 'Recurring category increases silently compress your end-of-month surplus.',
      action: `Trim ${topSpike.name} by ${formatCurrencyAmount(trimMinor, currency.symbol, currency.minorMultiplier)} over the next week to realign.`,
    });
  } else if (catEntries[0]) {
    const [topId, topAmt] = catEntries[0];
    const share = Math.round((topAmt / currentSummary.totalSpent) * 100);
    const catName = categories.find((c) => c.id === topId)?.name ?? topId;
    insights.push({
      id: 'top-share',
      observation: `${catName} drives ${share}% of your spending this month (${formatCurrencyAmount(topAmt, currency.symbol, currency.minorMultiplier)}).`,
      whyItMatters: 'Small reductions in your largest category move the needle faster than cutting tiny items.',
      action: `Set a weekly cap on ${catName} for the remaining ${daysLeft} days.`,
    });
  }

  if (budgetMinor > 0) {
    const diffMinor = budgetMinor - currentSummary.totalSpent;
    if (diffMinor < 0) {
      insights.push({
        id: 'over-budget',
        observation: `Spending is ${formatCurrencyAmount(Math.abs(diffMinor), currency.symbol, currency.minorMultiplier)} above your monthly target.`,
        whyItMatters: 'Unchecked overspending carries into next month or pulls directly from savings.',
        action: `Pause non-essential purchases for the next ${Math.min(7, daysLeft)} days and review discretionary categories.`,
      });
    } else if (prevSummary.totalSpent > 0) {
      const delta = currentSummary.totalSpent - prevSummary.totalSpent;
      if (delta > 0) {
        insights.push({
          id: 'pace-delta',
          observation: `Total spend is up ${formatCurrencyAmount(delta, currency.symbol, currency.minorMultiplier)} compared to all of last month.`,
          whyItMatters: `With ${daysLeft} days left, keeping daily outlays inside ${formatCurrencyAmount(Math.round(diffMinor / daysLeft), currency.symbol, currency.minorMultiplier)} prevents budget breach.`,
          action: 'Batch discretionary buys until next cycle or shift one planned spend out.',
        });
      }
    }
  }

  return insights;
}
