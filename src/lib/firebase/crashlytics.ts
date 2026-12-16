import { getApps } from '@react-native-firebase/app';
import {
  getCrashlytics,
  log,
  recordError,
  setAttribute,
  setCrashlyticsCollectionEnabled,
  setUserId,
} from '@react-native-firebase/crashlytics';

let initialized = false;

export function initializeCrashReporting(): void {
  if (initialized || getApps().length === 0) {
    return;
  }
  initialized = true;
  try {
    const crashlytics = getCrashlytics();
    void setCrashlyticsCollectionEnabled(crashlytics, !__DEV__);
  } catch {
    // Ignore in environments where Crashlytics native module is unavailable
  }
}

export function setCrashReportingUser(uid: string | null): void {
  if (getApps().length === 0) {
    return;
  }
  try {
    const crashlytics = getCrashlytics();
    void setUserId(crashlytics, uid ?? 'anonymous');
  } catch {
    // Ignore
  }
}

export function recordNonFatalError(error: unknown, context?: string): void {
  const err = error instanceof Error ? error : new Error(String(error));
  if (__DEV__) {
    console.warn(`[Lumen ErrorBoundary${context ? `:${context}` : ''}]`, err.message);
  }
  if (getApps().length === 0) {
    return;
  }
  try {
    const crashlytics = getCrashlytics();
    if (context) {
      log(crashlytics, `route:${context}`);
      void setAttribute(crashlytics, 'last_route', context);
    }
    recordError(crashlytics, err);
  } catch {
    // Never let crash reporting throw
  }
}
