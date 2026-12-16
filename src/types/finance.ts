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

export interface UserProfile {
  name: string;
  currency: CurrencyCode;
  monthlyIncome: number;
  onboardingDone: boolean;
  createdAt: Timestamp | null;
}

export interface Category {
  id: string;
  name: string;
  emoji: string;
  color: string;
  isDefault: boolean;
  sortOrder?: number;
}

export type TransactionType = 'expense' | 'income';
export type TransactionSource = 'manual' | 'text' | 'voice' | 'receipt';

export interface ExpenseTransaction {
  id: string;
  amount: number;
  type: TransactionType;
  categoryId: string;
  merchant: string;
  note: string;
  date: Timestamp;
  source: TransactionSource;
  mood?: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
  hasPendingWrites: boolean;
}

export interface NewTransactionInput {
  amount: number;
  type: TransactionType;
  categoryId: string;
  merchant: string;
  note: string;
  date: Date;
  source: TransactionSource;
  mood?: string;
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
