import type { Timestamp } from '@react-native-firebase/firestore';

export type CurrencyCode = 'INR' | 'USD' | 'EUR' | 'GBP' | 'AED' | 'SGD' | 'CAD' | 'AUD';

export interface CurrencyMeta {
  code: CurrencyCode;
  symbol: string;
  name: string;
  minorMultiplier: number;
}

export const CURRENCY_LIST: readonly CurrencyMeta[] = [
  { code: 'INR', symbol: '₹', name: 'Indian Rupee', minorMultiplier: 100 },
  { code: 'USD', symbol: '$', name: 'US Dollar', minorMultiplier: 100 },
  { code: 'EUR', symbol: '€', name: 'Euro', minorMultiplier: 100 },
  { code: 'GBP', symbol: '£', name: 'British Pound', minorMultiplier: 100 },
  { code: 'AED', symbol: 'د.إ', name: 'UAE Dirham', minorMultiplier: 100 },
  { code: 'SGD', symbol: 'S$', name: 'Singapore Dollar', minorMultiplier: 100 },
  { code: 'CAD', symbol: 'C$', name: 'Canadian Dollar', minorMultiplier: 100 },
  { code: 'AUD', symbol: 'A$', name: 'Australian Dollar', minorMultiplier: 100 },
];

export const CURRENCY_MAP: Record<CurrencyCode, CurrencyMeta> = CURRENCY_LIST.reduce(
  (acc, item) => {
    acc[item.code] = item;
    return acc;
  },
  {} as Record<CurrencyCode, CurrencyMeta>
);

export interface AccountBalances {
  bank: number;
  cash: number;
}

export interface UserProfile {
  name: string;
  currency: CurrencyCode;
  monthlyIncome: number;
  monthlyBudgetLimit?: number;
  budgetCycleStartKey?: string;
  onboardingDone: boolean;
  createdAt: Timestamp | null;
  balances?: AccountBalances;
  balancesSetAt?: Timestamp | null;
}

export interface Category {
  id: string;
  name: string;
  emoji: string;
  color: string;
  isDefault: boolean;
  sortOrder?: number;
}

export type AccountType = 'bank' | 'cash';
export type TransactionType = 'expense' | 'income' | 'transfer';
export type TransactionSource = 'manual' | 'text' | 'voice' | 'receipt';

export interface ExpenseTransaction {
  id: string;
  amount: number;
  type: TransactionType;
  account?: AccountType;
  categoryId: string;
  merchant: string;
  note: string;
  date: Timestamp;
  source: TransactionSource;
  mood?: string;
  upiRef?: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
  hasPendingWrites: boolean;
}

export interface NewTransactionInput {
  amount: number;
  type: TransactionType;
  account?: AccountType;
  categoryId: string;
  merchant: string;
  note: string;
  date: Date;
  source: TransactionSource;
  mood?: string;
  upiRef?: string;
}

export interface Budget {
  id: string;
  categoryId: string;
  month: string;
  limit: number;
  hasPendingWrites: boolean;
}

export interface Goal {
  id: string;
  name: string;
  emoji: string;
  target: number;
  saved: number;
  deadline: Timestamp | null;
  hasPendingWrites: boolean;
}

export interface MonthlySummary {
  id: string;
  totalSpent: number;
  totalIncome: number;
  byCategory: Record<string, number>;
  hasPendingWrites: boolean;
}

export interface MerchantMemoryEntry {
  merchantKey: string;
  categoryId: string;
}

export type RecurringFrequency = 'weekly' | 'monthly' | 'yearly';

export interface RecurringItem {
  id: string;
  name: string;
  amount: number;
  type: 'expense' | 'income';
  categoryId: string;
  account: AccountType;
  frequency: RecurringFrequency;
  nextDueDate: Timestamp;
  active: boolean;
  hasPendingWrites: boolean;
}

export interface NewRecurringInput {
  name: string;
  amount: number;
  type: 'expense' | 'income';
  categoryId: string;
  account: AccountType;
  frequency: RecurringFrequency;
  nextDueDate: Date;
  active: boolean;
}

export interface SeasonEvent {
  id: string;
  name: string;
  date: Timestamp;
  expectedCost: number;
  alreadySaved: number;
  hasPendingWrites: boolean;
}

export interface NewSeasonEventInput {
  name: string;
  date: Date;
  expectedCost: number;
  alreadySaved: number;
}

export type DebtDirection = 'theyOwe' | 'iOwe';

export interface DebtPayment {
  id: string;
  amount: number;
  account: AccountType;
  date: Timestamp;
  note: string;
  skipBalanceChange?: boolean;
  createdAt?: Timestamp;
}

export interface DebtEntry {
  id: string;
  person: string;
  amount: number;
  direction: DebtDirection;
  account: AccountType;
  date: Timestamp;
  note: string;
  payments: DebtPayment[];
  skipBalanceChange?: boolean;
  createdAt: Timestamp;
  hasPendingWrites: boolean;
}

export interface NewDebtInput {
  person: string;
  amount: number;
  direction: DebtDirection;
  account: AccountType;
  date: Date;
  note: string;
  skipBalanceChange?: boolean;
}

export interface NewDebtPaymentInput {
  amount: number;
  account: AccountType;
  date: Date;
  note: string;
  skipBalanceChange?: boolean;
}

export interface ItemPriceEntry {
  date: Timestamp;
  merchant: string;
  /** Integer minor units (e.g. paise) per canonical item `unit`. */
  unitPrice: number;
  /** Quantity expressed in canonical `unit`. */
  quantity: number;
  transactionId: string;
}

export interface TrackedItem {
  id: string;
  displayName: string;
  unit: string;
  entries: ItemPriceEntry[];
  hasPendingWrites: boolean;
}
