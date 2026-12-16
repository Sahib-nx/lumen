export interface CategorySliceItem {
  categoryId: string;
  label: string;
  emoji: string;
  color: string;
  amountMinor: number;
  sharePercent: number;
  [key: string]: unknown;
}

export interface DailySpendPoint {
  day: number;
  amountMajor: number;
  cumulativeMajor: number;
  [key: string]: unknown;
}

export interface MonthComparisonStats {
  currentSpentMinor: number;
  previousSpentMinor: number;
  deltaMinor: number;
  deltaPercent: number | null;
}

export interface ForecastCategoryWarning {
  categoryId: string;
  categoryName: string;
  projectedOverMinor: number;
  weeklyTrimMinor: number;
}

export interface MonthEndForecast {
  projectedSpendMinor: number;
  budgetMinor: number;
  projectedDeltaMinor: number;
  isOverBudget: boolean;
  observation: string;
  whyItMatters: string;
  action: string;
  categoryWarning: ForecastCategoryWarning | null;
}

export interface MoneyLeakReport {
  hasLeaks: boolean;
  totalLeakMinor: number;
  merchantCount: number;
  observation: string;
  whyItMatters: string;
  action: string;
}

export type RecurringCadence = 'weekly' | 'biweekly' | 'monthly';

export interface SubscriptionCandidate {
  id: string;
  merchant: string;
  categoryId: string;
  averageAmountMinor: number;
  cadence: RecurringCadence;
  occurrences: number;
  lastDateMs: number;
  nextExpectedDateMs: number;
}

export interface MoodPatternReport {
  hasEnoughData: boolean;
  observation: string;
  whyItMatters: string;
  action: string;
  loggedWithMoodCount: number;
}

export interface FutureYouHorizon {
  months: number;
  label: string;
  projectedSavedMinor: number;
  projectedSavedMajor: number;
  [key: string]: unknown;
}

export interface FutureYouProjection {
  monthlyPotentialMinor: number;
  horizons: FutureYouHorizon[];
  verdict: string;
}

export interface WeeklyAiSummary {
  weekKey: string;
  generatedAtMs: number;
  observation: string;
  whyItMatters: string;
  action: string;
  source: 'ai' | 'local';
}
