import { useEffect, useState } from 'react';
import {
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  Timestamp,
  writeBatch,
} from '@react-native-firebase/firestore';

import { useAuthStore } from '@/features/auth/authStore';
import { isValidDayKey } from '@/features/budgets/budgetMath';
import { getFirebaseServices, requireFirebaseServices } from '@/lib/firebase';
import {
  setDocWithStatus,
  type FirestoreWriteStatus,
} from '@/lib/firebase/writeStatus';
import { appStorage } from '@/lib/storage';
import { getDayKey, getMonthKey } from '@/lib/utils/date';
import type { AccountBalances, CurrencyCode, UserProfile } from '@/types/finance';

const BALANCES_PROMPT_DISMISSED_PREFIX = 'lumen.balances.prompt_dismissed.v1.';
const CYCLE_START_CACHE_PREFIX = 'lumen.budget.cycle_start.v1.';
const MONTHLY_BUDGET_CACHE_PREFIX = 'lumen.budget.monthly_limit.v1.';

export function getCachedBudgetCycleStartKey(uid?: string | null): string | null {
  const resolvedUid = uid ?? useAuthStore.getState().user?.uid;
  if (!resolvedUid) return null;
  const cached = appStorage.getString(`${CYCLE_START_CACHE_PREFIX}${resolvedUid}`);
  return isValidDayKey(cached) ? cached : null;
}

export function cacheBudgetCycleStartKey(uid: string, dayKey: string): void {
  if (isValidDayKey(dayKey)) {
    appStorage.setString(`${CYCLE_START_CACHE_PREFIX}${uid}`, dayKey);
  }
}

export function getCachedMonthlyBudgetMinor(uid?: string | null): number {
  const resolvedUid = uid ?? useAuthStore.getState().user?.uid;
  if (!resolvedUid) return 0;
  const raw = appStorage.getString(`${MONTHLY_BUDGET_CACHE_PREFIX}${resolvedUid}`);
  if (!raw) return 0;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}

export function cacheMonthlyBudgetMinor(uid: string, limitMinor: number): void {
  if (Number.isFinite(limitMinor) && limitMinor > 0) {
    appStorage.setString(`${MONTHLY_BUDGET_CACHE_PREFIX}${uid}`, String(Math.round(limitMinor)));
  }
}

let activeBalancesMeta: { uid: string | null; balancesSetAt: Timestamp | null } = {
  uid: null,
  balancesSetAt: null,
};

export function getActiveBalancesSetAt(uid?: string | null): Timestamp | null {
  const resolvedUid = uid ?? useAuthStore.getState().user?.uid ?? null;
  if (!resolvedUid || activeBalancesMeta.uid !== resolvedUid) {
    return null;
  }
  return activeBalancesMeta.balancesSetAt;
}

export function clearActiveBalancesCache(): void {
  activeBalancesMeta = { uid: null, balancesSetAt: null };
}

export function isBalancePromptDismissed(uid: string): boolean {
  return appStorage.getBoolean(`${BALANCES_PROMPT_DISMISSED_PREFIX}${uid}`) === true;
}

export function dismissBalancePrompt(uid: string): void {
  appStorage.setBoolean(`${BALANCES_PROMPT_DISMISSED_PREFIX}${uid}`, true);
}

export function clearBalancePromptDismissed(uid: string): void {
  appStorage.remove(`${BALANCES_PROMPT_DISMISSED_PREFIX}${uid}`);
}

function parseTimestampField(value: unknown): Timestamp | null {
  if (!value) {
    return null;
  }
  if (typeof (value as Timestamp).toDate === 'function') {
    return value as Timestamp;
  }
  if (typeof Timestamp === 'function' && value instanceof Timestamp) {
    return value;
  }
  return null;
}

function parseBalancesField(value: unknown): AccountBalances | undefined {
  if (!value || typeof value !== 'object') {
    return undefined;
  }
  const raw = value as Partial<AccountBalances>;
  const hasBank = typeof raw.bank === 'number' && Number.isFinite(raw.bank);
  const hasCash = typeof raw.cash === 'number' && Number.isFinite(raw.cash);
  if (!hasBank && !hasCash) {
    return undefined;
  }
  return {
    bank: hasBank ? Math.round(raw.bank!) : 0,
    cash: hasCash ? Math.round(raw.cash!) : 0,
  };
}

export interface UseProfileResult {
  profile: UserProfile | null;
  loading: boolean;
  hasPendingWrites: boolean;
  error: string | null;
}

export function useProfile(): UseProfileResult {
  const uid = useAuthStore((state) => state.user?.uid);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [hasPendingWrites, setHasPendingWrites] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const services = getFirebaseServices();
    if (!uid || !services) {
      return undefined;
    }

    const userRef = doc(services.firestore, 'users', uid);
    const unsubscribe = onSnapshot(
      userRef,
      { includeMetadataChanges: true },
      (snapshot) => {
        setHasPendingWrites(snapshot.metadata.hasPendingWrites);
        if (snapshot.exists()) {
          const data = snapshot.data() as Partial<UserProfile>;
          const balancesSetAt = parseTimestampField(data.balancesSetAt);
          const nextProfile: UserProfile = {
            name: typeof data.name === 'string' ? data.name : 'Friend',
            currency: (data.currency as CurrencyCode | undefined) ?? 'INR',
            monthlyIncome: typeof data.monthlyIncome === 'number' ? data.monthlyIncome : 0,
            monthlyBudgetLimit:
              typeof data.monthlyBudgetLimit === 'number' && data.monthlyBudgetLimit > 0
                ? Math.round(data.monthlyBudgetLimit)
                : undefined,
            budgetCycleStartKey: isValidDayKey(data.budgetCycleStartKey)
              ? data.budgetCycleStartKey
              : undefined,
            onboardingDone: data.onboardingDone === true,
            createdAt: (data.createdAt as Timestamp | null | undefined) ?? null,
            balances: parseBalancesField(data.balances),
            balancesSetAt,
          };
          if (nextProfile.budgetCycleStartKey) {
            cacheBudgetCycleStartKey(uid, nextProfile.budgetCycleStartKey);
          }
          if (nextProfile.monthlyBudgetLimit) {
            cacheMonthlyBudgetMinor(uid, nextProfile.monthlyBudgetLimit);
          }
          activeBalancesMeta = { uid, balancesSetAt };
          setProfile(nextProfile);
          if (nextProfile.onboardingDone) {
            useAuthStore.getState().setOnboardingDone(uid, true);
          }
        } else {
          activeBalancesMeta = { uid, balancesSetAt: null };
          setProfile(null);
        }
        setLoading(false);
        setError(null);
      },
      (err) => {
        setError(err.message);
        setLoading(false);
      }
    );

    return unsubscribe;
  }, [uid]);

  if (!uid) {
    return { profile: null, loading: false, hasPendingWrites: false, error: null };
  }

  return { profile, loading, hasPendingWrites, error };
}

export interface OnboardingInput {
  name: string;
  currency: CurrencyCode;
  monthlyIncome: number;
  monthlyBudgetLimit: number;
}

/**
 * Persists onboarding profile and initial monthly overall budget to Firestore local cache immediately.
 */
export async function saveOnboardingProfile(input: OnboardingInput): Promise<void> {
  const { firestore } = requireFirebaseServices();
  const uid = useAuthStore.getState().user?.uid;
  if (!uid) {
    throw new Error('You must be signed in to save onboarding.');
  }

  const month = getMonthKey();
  const cycleStartKey = getDayKey();
  const batch = writeBatch(firestore);
  const userRef = doc(firestore, 'users', uid);

  const budgetLimitMinor =
    input.monthlyBudgetLimit > 0 ? Math.round(input.monthlyBudgetLimit) : 0;

  batch.set(
    userRef,
    {
      name: input.name.trim() || 'Friend',
      currency: input.currency,
      monthlyIncome: Math.max(0, Math.round(input.monthlyIncome)),
      ...(budgetLimitMinor > 0 ? { monthlyBudgetLimit: budgetLimitMinor } : {}),
      budgetCycleStartKey: cycleStartKey,
      onboardingDone: true,
      createdAt: serverTimestamp(),
    },
    { merge: true }
  );

  cacheBudgetCycleStartKey(uid, cycleStartKey);
  if (budgetLimitMinor > 0) {
    cacheMonthlyBudgetMinor(uid, budgetLimitMinor);
  }

  if (input.monthlyBudgetLimit > 0) {
    const budgetRef = doc(firestore, 'users', uid, 'budgets', `${month}_overall`);
    batch.set(
      budgetRef,
      {
        categoryId: 'overall',
        month,
        limit: Math.round(input.monthlyBudgetLimit),
      },
      { merge: true }
    );
  }

  useAuthStore.getState().setOnboardingDone(uid, true);
  void batch.commit().catch(() => {
    // Queued in Firestore offline cache until network returns
  });
}

export async function updateUserCurrency(currency: CurrencyCode): Promise<void> {
  const { firestore } = requireFirebaseServices();
  const uid = useAuthStore.getState().user?.uid;
  if (!uid) {
    return;
  }
  const userRef = doc(firestore, 'users', uid);
  void setDoc(userRef, { currency }, { merge: true }).catch(() => undefined);
}

/**
 * Persists Bank & Cash balances (integer paise) on users/{uid}, setting balancesSetAt
 * on first configuration with client Timestamp.now() so offline writes track immediately.
 */
export function saveUserBalances(
  bankMinor: number,
  cashMinor: number,
  existingSetAt?: Timestamp | null
): void {
  const { firestore } = requireFirebaseServices();
  const uid = useAuthStore.getState().user?.uid;
  if (!uid) {
    throw new Error('You must be signed in to save balances.');
  }

  const resolvedSetAt = existingSetAt ?? getActiveBalancesSetAt(uid) ?? Timestamp.now();
  activeBalancesMeta = { uid, balancesSetAt: resolvedSetAt };

  const userRef = doc(firestore, 'users', uid);
  void setDoc(
    userRef,
    {
      balances: {
        bank: Math.round(bankMinor),
        cash: Math.round(cashMinor),
      },
      balancesSetAt: resolvedSetAt,
    },
    { merge: true }
  ).catch(() => undefined);
}

export async function saveUserBalancesAsync(
  bankMinor: number,
  cashMinor: number,
  existingSetAt?: Timestamp | null
): Promise<FirestoreWriteStatus> {
  const { firestore } = requireFirebaseServices();
  const uid = useAuthStore.getState().user?.uid;
  if (!uid) {
    throw new Error('You must be signed in to update balances.');
  }
  const roundedBank = Math.round(bankMinor);
  const roundedCash = Math.round(cashMinor);
  if (!Number.isFinite(roundedBank) || !Number.isFinite(roundedCash)) {
    throw new Error('Invalid balance amount.');
  }
  const resolvedSetAt = existingSetAt ?? getActiveBalancesSetAt(uid) ?? Timestamp.now();
  const status = await setDocWithStatus(
    doc(firestore, 'users', uid),
    {
      balances: {
        bank: roundedBank,
        cash: roundedCash,
      },
      balancesSetAt: resolvedSetAt,
    },
    { merge: true }
  );
  activeBalancesMeta = { uid, balancesSetAt: resolvedSetAt };
  return status;
}

/**
 * Persists the active 30-day budgeting cycle start day key ("YYYY-MM-DD") locally and in Firestore.
 */
export function saveBudgetCycleStartKey(dayKey: string): void {
  if (!isValidDayKey(dayKey)) {
    return;
  }
  const uid = useAuthStore.getState().user?.uid;
  if (!uid) {
    return;
  }
  cacheBudgetCycleStartKey(uid, dayKey);
  const services = getFirebaseServices();
  if (!services) {
    return;
  }
  const userRef = doc(services.firestore, 'users', uid);
  void setDoc(userRef, { budgetCycleStartKey: dayKey }, { merge: true }).catch(() => undefined);
}
