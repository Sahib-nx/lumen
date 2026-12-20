import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';

import {
  clearWakeDetectedNotification,
  isBackgroundServiceAvailable,
  isBackgroundWakeWordServiceRunning,
  launchLumaVoiceScreen,
  showWakeDetectedNotification,
  startBackgroundWakeWordService,
  stopBackgroundWakeWordService,
  subscribeBackgroundServiceStopped,
} from './lumaWakeWordService';
import { useLumaVoiceSettingsStore } from './lumaVoiceSettingsStore';
import { createDefaultWakeWordEngine } from './nitroWakeWordEngine';
import { registerWakeWordReleaseHook } from './wakeWordCoordinator';
import type { WakeWordEngine } from './wakeWordTypes';

/**
 * Manages the single on-device "Hey Luma" wake-word listener across:
 *  - Stage 2 foreground-only mode (default, backgroundWakeWordEnabled === false).
 *  - Stage 3 opt-in background / best-effort screen-off mode backed by
 *    LumaWakeWordForegroundService (type="microphone").
 *
 * Safety invariants:
 *  - Always releases AudioRecord & stops the FGS BEFORE opening Gemini Live.
 *  - Never starts a microphone FGS from the background (Android 14+ restriction).
 *  - Never auto-launches Activity or opens Gemini Live behind lock screen; posts
 *    a high-priority wake notification deep-linking to `lumen://luma-voice` instead.
 */
export function useWakeWordLifecycle(params: {
  enabled: boolean;
  onDetected: () => void;
}): void {
  const wakeWordEnabled = useLumaVoiceSettingsStore((s) => s.wakeWordEnabled);
  const backgroundWakeWordEnabled = useLumaVoiceSettingsStore((s) => s.backgroundWakeWordEnabled);
  const sessionActive = useLumaVoiceSettingsStore((s) => s.sessionActive);
  const setWakeWordStatus = useLumaVoiceSettingsStore((s) => s.setWakeWordStatus);
  const setSessionActive = useLumaVoiceSettingsStore((s) => s.setSessionActive);
  const setBackgroundServiceActive = useLumaVoiceSettingsStore((s) => s.setBackgroundServiceActive);
  const setWakeWordEnabled = useLumaVoiceSettingsStore((s) => s.setWakeWordEnabled);
  const setBackgroundWakeWordEnabled = useLumaVoiceSettingsStore(
    (s) => s.setBackgroundWakeWordEnabled
  );

  const engineRef = useRef<WakeWordEngine | null>(null);
  const onDetectedRef = useRef(params.onDetected);
  const appStateRef = useRef<string>(AppState.currentState || 'active');
  const activatingRef = useRef(false);
  const syncSeqRef = useRef(0);
  const bgActiveRef = useRef(false);
  const lastAutoLaunchAtRef = useRef(0);

  useEffect(() => {
    onDetectedRef.current = params.onDetected;
  }, [params.onDetected]);

  useEffect(() => {
    if (!sessionActive) {
      activatingRef.current = false;
    }
  }, [sessionActive]);

  useEffect(() => {
    return registerWakeWordReleaseHook(async () => {
      syncSeqRef.current += 1;
      await engineRef.current?.stopListening();
      if (bgActiveRef.current) {
        bgActiveRef.current = false;
        setBackgroundServiceActive(false);
        await stopBackgroundWakeWordService();
      }
      clearWakeDetectedNotification();
    });
  }, [setBackgroundServiceActive]);

  useEffect(() => {
    const unsubStopped = subscribeBackgroundServiceStopped((reason) => {
      syncSeqRef.current += 1;
      bgActiveRef.current = false;
      setBackgroundServiceActive(false);
      void engineRef.current?.stopListening();

      if (reason === 'user_action') {
        // Explicit Stop tap on the persistent notification halts all listening immediately.
        setWakeWordEnabled(false);
        setWakeWordStatus('paused', null);
        return;
      }
      if (reason === 'permission_revoked' || reason === 'permission_denied') {
        setBackgroundWakeWordEnabled(false);
        setWakeWordStatus(
          'permission_denied',
          'Microphone permission is required for background "Hey Luma" listening.'
        );
        return;
      }
      setWakeWordStatus('paused', 'Background listening stopped by Android.');
    });

    return () => {
      unsubStopped();
    };
  }, [
    setBackgroundServiceActive,
    setBackgroundWakeWordEnabled,
    setWakeWordEnabled,
    setWakeWordStatus,
  ]);

  useEffect(() => {
    if (!params.enabled || !wakeWordEnabled) {
      syncSeqRef.current += 1;
      activatingRef.current = false;
      if (bgActiveRef.current) {
        bgActiveRef.current = false;
        setBackgroundServiceActive(false);
        void stopBackgroundWakeWordService();
      }
      if (engineRef.current) {
        engineRef.current.dispose();
        engineRef.current = null;
      }
      setWakeWordStatus('paused', null);
      return undefined;
    }

    const engine = engineRef.current ?? createDefaultWakeWordEngine();
    engineRef.current = engine;
    const useBackgroundService = backgroundWakeWordEnabled && isBackgroundServiceAvailable();

    const stopServiceIfActive = async () => {
      if (bgActiveRef.current) {
        bgActiveRef.current = false;
        setBackgroundServiceActive(false);
        await stopBackgroundWakeWordService();
      }
    };

    const unsubDetect = engine.onWakeWordDetected(() => {
      if (activatingRef.current || useLumaVoiceSettingsStore.getState().sessionActive) {
        return;
      }

      // Scenarios B & C: app is minimized or screen is locked.
      // With user-granted "Display over other apps" (SYSTEM_ALERT_WINDOW), attempt
      // legitimate direct launch (unlocked) or minimal LumaWakeActivity screen wake +
      // keyguard unlock prompt (locked). Fall back to Stage 3 high-priority wake alert.
      if (appStateRef.current !== 'active') {
        if (!useBackgroundService || !bgActiveRef.current) {
          return;
        }
        const now = Date.now();
        if (now - lastAutoLaunchAtRef.current < 3500) {
          return;
        }
        const { autoOpenEnabled, wakeScreenOnLockEnabled } = useLumaVoiceSettingsStore.getState();
        if (autoOpenEnabled) {
          lastAutoLaunchAtRef.current = now;
          void (async () => {
            const res = await launchLumaVoiceScreen({
              wakeScreenOnLock: wakeScreenOnLockEnabled,
            });
            if (res.launched && res.mode === 'direct') {
              syncSeqRef.current += 1;
              await engine.stopListening();
              await stopServiceIfActive();
              clearWakeDetectedNotification();
              setWakeWordStatus('paused', null);
              return;
            }
            if (res.launched) {
              // wake_activity is waking the screen & prompting unlock; LumaVoiceScreen
              // releases AudioRecord via wakeWordCoordinator once unlocked.
              clearWakeDetectedNotification();
              return;
            }
            void showWakeDetectedNotification({
              title: 'Hey Luma heard you',
              body: 'Tap to start talking with Luma.',
            });
          })();
          return;
        }
        void showWakeDetectedNotification({
          title: 'Hey Luma heard you',
          body: 'Tap to start talking with Luma.',
        });
        return;
      }

      // Scenario A (foreground): preserve exact Stage 2 hands-free activation.
      activatingRef.current = true;
      syncSeqRef.current += 1;

      void (async () => {
        await engine.stopListening();
        await stopServiceIfActive();
        clearWakeDetectedNotification();
        setWakeWordStatus('paused', null);
        if (appStateRef.current !== 'active') {
          activatingRef.current = false;
          return;
        }
        setSessionActive(true);
        onDetectedRef.current();
      })();
    });

    const unsubError = engine.onError((msg) => {
      setWakeWordStatus(engine.getStatus(), msg);
    });

    const syncListener = async (state: string, activeSession: boolean) => {
      const seq = ++syncSeqRef.current;

      // Active Gemini Live session owns the microphone exclusively.
      if (activeSession || activatingRef.current) {
        await engine.stopListening();
        await stopServiceIfActive();
        if (seq === syncSeqRef.current) {
          setWakeWordStatus('paused', engine.getLastError());
        }
        return;
      }

      // App is backgrounded / screen locked.
      if (state !== 'active') {
        if (useBackgroundService && bgActiveRef.current) {
          // Keep existing microphone FGS + engine running.
          return;
        }
        await engine.stopListening();
        if (!useBackgroundService) {
          await stopServiceIfActive();
        }
        if (seq === syncSeqRef.current) {
          setWakeWordStatus('paused', engine.getLastError());
        }
        return;
      }

      // App is active in the foreground.
      if (useBackgroundService) {
        if (!bgActiveRef.current) {
          const alreadyRunning = await isBackgroundWakeWordServiceRunning();
          if (seq !== syncSeqRef.current) {
            return;
          }
          if (alreadyRunning) {
            bgActiveRef.current = true;
            setBackgroundServiceActive(true);
          } else {
            const started = await startBackgroundWakeWordService({
              title: 'Lumen is listening for "Hey Luma"',
              text: 'On-device only · No audio uploaded · Tap to open',
            });
            if (seq !== syncSeqRef.current) {
              if (started.ok) {
                await stopBackgroundWakeWordService();
              }
              return;
            }
            if (started.ok) {
              bgActiveRef.current = true;
              setBackgroundServiceActive(true);
            } else {
              bgActiveRef.current = false;
              setBackgroundServiceActive(false);
              if (started.errorCode === 'permission_denied') {
                setWakeWordStatus(
                  'permission_denied',
                  started.message ?? 'Microphone permission is required for "Hey Luma".'
                );
                return;
              }
              // Non-permission failure: gracefully fall back to foreground listening.
            }
          }
        }
      } else if (bgActiveRef.current) {
        await stopServiceIfActive();
      }

      const nextStatus = await engine.startListening();
      if (seq !== syncSeqRef.current) {
        if (nextStatus === 'listening') {
          await engine.stopListening();
        }
        return;
      }
      if (nextStatus !== 'listening' && bgActiveRef.current) {
        await stopServiceIfActive();
      }
      setWakeWordStatus(nextStatus, engine.getLastError());
    };

    void syncListener(appStateRef.current, sessionActive);

    const sub = AppState.addEventListener('change', (nextState) => {
      appStateRef.current = nextState;
      void syncListener(nextState, useLumaVoiceSettingsStore.getState().sessionActive);
    });

    return () => {
      syncSeqRef.current += 1;
      sub.remove();
      unsubDetect();
      unsubError();
    };
  }, [
    backgroundWakeWordEnabled,
    params.enabled,
    sessionActive,
    setBackgroundServiceActive,
    setSessionActive,
    setWakeWordStatus,
    wakeWordEnabled,
  ]);

  useEffect(() => {
    return () => {
      syncSeqRef.current += 1;
      if (bgActiveRef.current) {
        bgActiveRef.current = false;
        void stopBackgroundWakeWordService();
      }
      engineRef.current?.dispose();
      engineRef.current = null;
    };
  }, []);
}
