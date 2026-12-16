import { normalizeMerchantKey } from '@/lib/utils/date';
import type { ExpenseTransaction } from '@/types/finance';
import type { RecurringCadence, SubscriptionCandidate } from './analyticsTypes';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function classifyCadence(avgGapDays: number): RecurringCadence | null {
  if (avgGapDays >= 5 && avgGapDays <= 9) return 'weekly';
  if (avgGapDays >= 12 && avgGapDays <= 17) return 'biweekly';
  if (avgGapDays >= 25 && avgGapDays <= 35) return 'monthly';
  return null;
}

export function detectRecurringCharges(
  transactions: readonly ExpenseTransaction[],
  now: Date = new Date()
): SubscriptionCandidate[] {
  const byMerchant = new Map<string, ExpenseTransaction[]>();
  for (const tx of transactions) {
    if (tx.type !== 'expense' || !tx.merchant.trim()) continue;
    const key = normalizeMerchantKey(tx.merchant);
    if (!key) continue;
    const list = byMerchant.get(key) ?? [];
    list.push(tx);
    byMerchant.set(key, list);
  }

  const candidates: SubscriptionCandidate[] = [];
  for (const [key, list] of byMerchant.entries()) {
    if (list.length < 2) continue;
    const sorted = [...list].sort((a, b) => a.date.toDate().getTime() - b.date.toDate().getTime());
    const amounts = sorted.map((t) => t.amount);
    const avgAmount = amounts.reduce((sum, val) => sum + val, 0) / amounts.length;
    if (avgAmount <= 0) continue;

    // Amounts within +/- 20% suggest a subscription or recurring bill.
    const consistentAmounts = amounts.every((val) => Math.abs(val - avgAmount) / avgAmount <= 0.2);
    if (!consistentAmounts) continue;

    const gaps: number[] = [];
    for (let i = 1; i < sorted.length; i += 1) {
      const prevMs = sorted[i - 1]!.date.toDate().getTime();
      const currMs = sorted[i]!.date.toDate().getTime();
      gaps.push((currMs - prevMs) / MS_PER_DAY);
    }

    const avgGapDays = gaps.reduce((s, g) => s + g, 0) / gaps.length;
    const cadence = classifyCadence(avgGapDays);
    if (!cadence) continue;

    const lastTx = sorted[sorted.length - 1]!;
    const lastMs = lastTx.date.toDate().getTime();
    const intervalDays = cadence === 'weekly' ? 7 : cadence === 'biweekly' ? 14 : 30;
    let nextExpectedMs = lastMs + intervalDays * MS_PER_DAY;
    while (nextExpectedMs < now.getTime() - MS_PER_DAY) {
      nextExpectedMs += intervalDays * MS_PER_DAY;
    }

    candidates.push({
      id: key,
      merchant: lastTx.merchant.trim(),
      categoryId: lastTx.categoryId,
      averageAmountMinor: Math.round(avgAmount),
      cadence,
      occurrences: sorted.length,
      lastDateMs: lastMs,
      nextExpectedDateMs: nextExpectedMs,
    });
  }

  return candidates.sort((a, b) => a.nextExpectedDateMs - b.nextExpectedDateMs);
}
