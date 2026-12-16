import { formatCurrencyAmount, getMonthBounds } from '@/lib/utils/date';
import type { CurrencyMeta, ExpenseTransaction } from '@/types/finance';
import type {
  DailySpendPoint,
  FutureYouHorizon,
  FutureYouProjection,
  MoodPatternReport,
} from './analyticsTypes';

export function buildDailySpendSeries(
  monthKey: string,
  transactions: readonly ExpenseTransaction[],
  currency: CurrencyMeta
): DailySpendPoint[] {
  const { start, end } = getMonthBounds(monthKey);
  const totalDays = new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate();
  const dailyTotalsMinor = new Array<number>(totalDays).fill(0);

  for (const tx of transactions) {
    if (tx.type !== 'expense') continue;
    const txDate = tx.date.toDate();
    if (txDate >= start && txDate < end) {
      const idx = txDate.getDate() - 1;
      if (idx >= 0 && idx < totalDays) {
        dailyTotalsMinor[idx] = (dailyTotalsMinor[idx] ?? 0) + tx.amount;
      }
    }
  }

  let runningMinor = 0;
  return dailyTotalsMinor.map((minor, idx) => {
    runningMinor += minor;
    return {
      day: idx + 1,
      amountMajor: Math.round((minor / currency.minorMultiplier) * 100) / 100,
      cumulativeMajor: Math.round((runningMinor / currency.minorMultiplier) * 100) / 100,
    };
  });
}

export function analyzeMoodPatterns(
  transactions: readonly ExpenseTransaction[]
): MoodPatternReport {
  const expensesWithMood = transactions.filter(
    (tx) => tx.type === 'expense' && typeof tx.mood === 'string' && tx.mood.length > 0
  );

  if (expensesWithMood.length < 3) {
    return {
      hasEnoughData: false,
      loggedWithMoodCount: expensesWithMood.length,
      observation:
        expensesWithMood.length === 0
          ? 'Tap a mood emoji after logging expenses to uncover emotional spending triggers.'
          : `${expensesWithMood.length} expenses tagged with mood so far — need 3+ to detect patterns.`,
      whyItMatters: 'Spotting when and why impulse or regret purchases happen saves more than strict willpower.',
      action: 'Tag your next couple of purchases with how you felt at checkout.',
    };
  }

  const regretTxs = expensesWithMood.filter((tx) => tx.mood === 'regret' || tx.mood === 'impulse');
  const lateNightWithMood = expensesWithMood.filter((tx) => tx.date.toDate().getHours() >= 21);

  if (lateNightWithMood.length >= 2) {
    const lateNightRegret = lateNightWithMood.filter(
      (tx) => tx.mood === 'regret' || tx.mood === 'impulse'
    );
    const latePct = Math.round((lateNightRegret.length / lateNightWithMood.length) * 100);
    if (latePct >= 50) {
      return {
        hasEnoughData: true,
        loggedWithMoodCount: expensesWithMood.length,
        observation: `You regret or impulse-tag ${latePct}% of late-night orders after 9 PM.`,
        whyItMatters: 'Late-evening fatigue lowers purchase friction on delivery and convenience apps.',
        action: 'Add a 15-minute cooling-off pause for orders placed after 9 PM.',
      };
    }
  }

  const byMoodCount = new Map<string, number>();
  for (const tx of expensesWithMood) {
    const mood = tx.mood ?? 'calm';
    byMoodCount.set(mood, (byMoodCount.get(mood) ?? 0) + 1);
  }

  if (regretTxs.length > 0) {
    const sharePct = Math.round((regretTxs.length / expensesWithMood.length) * 100);
    return {
      hasEnoughData: true,
      loggedWithMoodCount: expensesWithMood.length,
      observation: `${sharePct}% of your mood-tagged purchases were impulse or regret spends.`,
      whyItMatters: 'Trimming low-satisfaction spends frees money without affecting things you actually enjoy.',
      action: 'Before non-essential checkouts, ask if this feels like a "Worth it" purchase.',
    };
  }

  return {
    hasEnoughData: true,
    loggedWithMoodCount: expensesWithMood.length,
    observation: `${expensesWithMood.length} mood-tagged expenses logged with strong intentionality.`,
    whyItMatters: 'Aligning money with purchases that feel genuinely worth it reduces budget fatigue.',
    action: 'Keep tagging mood on discretionary spends to maintain awareness.',
  };
}

export function computeFutureYouProjection(params: {
  discretionarySpendMinor: number;
  trimPercent: number;
  extraMonthlySaveMinor: number;
  currency: CurrencyMeta;
}): FutureYouProjection {
  const clampedTrim = Math.max(0, Math.min(50, params.trimPercent));
  const clampedExtra = Math.max(0, params.extraMonthlySaveMinor);

  const trimmedMonthlyMinor = Math.round((params.discretionarySpendMinor * clampedTrim) / 100);
  const monthlyPotentialMinor = trimmedMonthlyMinor + clampedExtra;

  const horizons: FutureYouHorizon[] = [3, 6, 12].map((months) => {
    const savedMinor = monthlyPotentialMinor * months;
    return {
      months,
      label: `${months}M`,
      projectedSavedMinor: savedMinor,
      projectedSavedMajor: Math.round(savedMinor / params.currency.minorMultiplier),
    };
  });

  const twelveMonth = horizons[2]!;
  const fmt = (minor: number) =>
    formatCurrencyAmount(minor, params.currency.symbol, params.currency.minorMultiplier);

  const verdict =
    monthlyPotentialMinor <= 0
      ? 'Move either slider above to preview how small trims compound over 3 to 12 months.'
      : `Trimming ${clampedTrim}% plus ${fmt(clampedExtra)}/mo builds ${fmt(twelveMonth.projectedSavedMinor)} in 12 months.`;

  return {
    monthlyPotentialMinor,
    horizons,
    verdict,
  };
}
