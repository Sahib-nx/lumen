import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';

import { showToast } from '@/lib/toastStore';
import { syncExpoOtaOnLaunch } from './updateManifest';
import { useUpdaterStore } from './updaterStore';

/**
 * Runs non-blocking launch & foreground update checks (capped at once every 6h)
 * and displays an "Updated just now" toast when an Expo OTA update took effect.
 */
export function useAppUpdaterLifecycle(enabled: boolean): void {
  const checkForUpdates = useUpdaterStore((s) => s.checkForUpdates);
  const appStateRef = useRef<string>(AppState.currentState || 'active');

  useEffect(() => {
    if (!enabled) {
      return undefined;
    }

    const timer = setTimeout(() => {
      void checkForUpdates();
      void syncExpoOtaOnLaunch().then((justUpdated) => {
        if (justUpdated) {
          showToast({ message: 'Updated just now', variant: 'success' });
        }
      });
    }, 1200);

    const subscription = AppState.addEventListener('change', (nextState) => {
      const prev = appStateRef.current;
      appStateRef.current = nextState;
      if ((prev === 'background' || prev === 'inactive') && nextState === 'active') {
        void checkForUpdates();
      }
    });

    return () => {
      clearTimeout(timer);
      subscription.remove();
    };
  }, [checkForUpdates, enabled]);
}
