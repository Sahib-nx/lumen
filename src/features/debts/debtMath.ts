import type { Timestamp } from '@react-native-firebase/firestore';

import {
  normalizeAccount,
  shouldAffectBalances,
} from '@/features/transactions/balanceMath';
import { formatCurrencyAmount } from '@/lib/utils/date';
import type {
  AccountBalances,
  AccountType,
  CurrencyMeta,
  DebtDirection,
  DebtEntry,
  DebtPayment,
} from '@/types/finance';

export interface UdhaarTotals {
  youWillGetMinor: number;
  youOweMinor: number;
}

export interface PersonDebtGroup {
  key: string;
  person: string;
  theyOwePendingMinor: number;
  iOwePendingMinor: number;
  netPendingMinor: number;
  entries: DebtEntry[];
}

export function getDebtPaidMinor(debt: Pick<DebtEntry, 'payments'>): number {
  return debt.payments.reduce((sum, p) => sum + Math.max(0, Math.round(p.amount)), 0);
}

export function getDebtPendingMinor(debt: Pick<DebtEntry, 'amount' | 'payments'>): number {
  return Math.max(0, Math.round(debt.amount) - getDebtPaidMinor(debt));
}

export function computeUdhaarTotals(debts: readonly DebtEntry[]): UdhaarTotals {
  let youWillGetMinor = 0;
  let youOweMinor = 0;

  for (const debt of debts) {
    const pending = getDebtPendingMinor(debt);
    if (debt.direction === 'theyOwe') {
      youWillGetMinor += pending;
    } else {
      youOweMinor += pending;
    }
  }

  return { youWillGetMinor, youOweMinor };
}

export function groupDebtsByPerson(debts: readonly DebtEntry[]): PersonDebtGroup[] {
  const map = new Map<string, PersonDebtGroup>();

  for (const debt of debts) {
    const trimmed = debt.person.trim() || 'Unknown';
    const key = trimmed.toLowerCase();
    const pending = getDebtPendingMinor(debt);
    const existing = map.get(key) ?? {
      key,
      person: trimmed,
      theyOwePendingMinor: 0,
      iOwePendingMinor: 0,
      netPendingMinor: 0,
      entries: [],
    };

    if (debt.direction === 'theyOwe') {
      existing.theyOwePendingMinor += pending;
      existing.netPendingMinor += pending;
    } else {
      existing.iOwePendingMinor += pending;
      existing.netPendingMinor -= pending;
    }
    existing.entries.push(debt);
    map.set(key, existing);
  }

  return Array.from(map.values()).sort((a, b) => {
    const aActive = a.theyOwePendingMinor + a.iOwePendingMinor;
    const bActive = b.theyOwePendingMinor + b.iOwePendingMinor;
    if ((aActive > 0) !== (bActive > 0)) {
      return bActive > 0 ? 1 : -1;
    }
    return bActive - aActive;
  });
}

/**
 * Lending (`theyOwe`) subtracts from account; borrowing (`iOwe`) adds to account.
 */
export function computeDebtPrincipalBalanceDelta(
  direction: DebtDirection,
  account: AccountType,
  amountMinor: number,
  skipBalanceChange?: boolean
): AccountBalances {
  if (skipBalanceChange) {
    return { bank: 0, cash: 0 };
  }
  const amt = Math.round(amountMinor);
  if (amt <= 0) {
    return { bank: 0, cash: 0 };
  }
  const resolved = normalizeAccount(account);
  const signed = direction === 'theyOwe' ? -amt : amt;
  return resolved === 'cash' ? { bank: 0, cash: signed } : { bank: signed, cash: 0 };
}

/**
 * Receiving repayment (`theyOwe`) adds to account; repaying (`iOwe`) subtracts from account.
 */
export function computeDebtPaymentBalanceDelta(
  direction: DebtDirection,
  account: AccountType,
  amountMinor: number,
  skipBalanceChange?: boolean
): AccountBalances {
  if (skipBalanceChange) {
    return { bank: 0, cash: 0 };
  }
  const amt = Math.round(amountMinor);
  if (amt <= 0) {
    return { bank: 0, cash: 0 };
  }
  const resolved = normalizeAccount(account);
  const signed = direction === 'theyOwe' ? amt : -amt;
  return resolved === 'cash' ? { bank: 0, cash: signed } : { bank: signed, cash: 0 };
}

export function computeDebtNetBalanceDelta(
  debt: Pick<DebtEntry, 'direction' | 'account' | 'amount' | 'skipBalanceChange' | 'createdAt' | 'payments'>,
  balancesSetAt: Timestamp | Date | null | undefined,
  overrideDirection?: DebtDirection
): AccountBalances {
  const direction = overrideDirection ?? debt.direction;
  let bank = 0;
  let cash = 0;

  if (shouldAffectBalances(debt.createdAt, balancesSetAt)) {
    const pDelta = computeDebtPrincipalBalanceDelta(
      direction,
      debt.account,
      debt.amount,
      debt.skipBalanceChange
    );
    bank += pDelta.bank;
    cash += pDelta.cash;
  }

  for (const payment of debt.payments) {
    const paymentTs = (payment as DebtPayment & { createdAt?: Timestamp }).createdAt ?? payment.date;
    if (shouldAffectBalances(paymentTs, balancesSetAt)) {
      const payDelta = computeDebtPaymentBalanceDelta(
        direction,
        payment.account,
        payment.amount,
        payment.skipBalanceChange
      );
      bank += payDelta.bank;
      cash += payDelta.cash;
    }
  }

  return { bank, cash };
}

export function buildUdhaarReminderMessage(
  person: string,
  pendingMinor: number,
  currency: CurrencyMeta
): string {
  const formatted = formatCurrencyAmount(pendingMinor, currency.symbol, currency.minorMultiplier);
  const cleanName = person.trim() || 'there';
  return `Hi ${cleanName}, hope you're doing well! Just a gentle reminder about the ${formatted} pending from earlier. No rush — whenever convenient, please let me know. Thanks!`;
}
