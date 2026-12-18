import type { Timestamp } from '@react-native-firebase/firestore';

import type { AccountBalances, AccountType, TransactionType } from '@/types/finance';

export function normalizeAccount(account?: AccountType | null): AccountType {
  return account === 'cash' ? 'cash' : 'bank';
}

export function toEpochMillis(ts: Timestamp | Date | null | undefined): number | null {
  if (!ts) {
    return null;
  }
  if (ts instanceof Date) {
    return ts.getTime();
  }
  if (typeof (ts as Timestamp).toMillis === 'function') {
    return (ts as Timestamp).toMillis();
  }
  if (typeof (ts as Timestamp).toDate === 'function') {
    return (ts as Timestamp).toDate().getTime();
  }
  return null;
}

export function toDateValue(ts: Timestamp | Date | null | undefined, fallback: Date = new Date()): Date {
  const ms = toEpochMillis(ts);
  return ms !== null ? new Date(ms) : fallback;
}

/**
 * Returns true only when balances have been initialized and the entry was created at or after balancesSetAt.
 */
export function shouldAffectBalances(
  createdAt: Timestamp | Date | null | undefined,
  balancesSetAt: Timestamp | Date | null | undefined
): boolean {
  const setAtMs = toEpochMillis(balancesSetAt);
  if (setAtMs === null) {
    return false;
  }
  const createdMs = toEpochMillis(createdAt);
  if (createdMs === null) {
    return false;
  }
  return createdMs >= setAtMs;
}

/**
 * Computes signed integer-paise deltas for Bank and Cash for a single transaction.
 * For transfers, `account` is the source account ('bank' = Bank -> Cash, 'cash' = Cash -> Bank).
 */
export function computeTransactionBalanceDelta(
  type: TransactionType,
  account: AccountType | undefined,
  amountMinor: number
): AccountBalances {
  const amt = Math.round(amountMinor);
  if (amt <= 0) {
    return { bank: 0, cash: 0 };
  }
  const resolved = normalizeAccount(account);

  if (type === 'expense') {
    return resolved === 'cash' ? { bank: 0, cash: -amt } : { bank: -amt, cash: 0 };
  }
  if (type === 'income') {
    return resolved === 'cash' ? { bank: 0, cash: amt } : { bank: amt, cash: 0 };
  }
  return resolved === 'bank' ? { bank: -amt, cash: amt } : { bank: amt, cash: -amt };
}

export function invertBalanceDelta(delta: AccountBalances): AccountBalances {
  return {
    bank: delta.bank === 0 ? 0 : -delta.bank,
    cash: delta.cash === 0 ? 0 : -delta.cash,
  };
}

export function diffBalanceDeltas(nextDelta: AccountBalances, prevDelta: AccountBalances): AccountBalances {
  return {
    bank: nextDelta.bank - prevDelta.bank,
    cash: nextDelta.cash - prevDelta.cash,
  };
}
