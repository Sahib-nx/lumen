import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';

import { useLumaVoiceSettingsStore } from './lumaVoiceSettingsStore';
import { createDefaultWakeWordEngine } from './nitroWakeWordEngine';
import { registerWakeWordReleaseHook } from './wakeWordCoordinator';
import type { WakeWordEngine } from './wakeWordTypes';

/**
 * Manages the single foreground-only on-device "Hey Luma" wake-word listener.
 *
 * Safety invariants:
 *  - Runs strictly while the app is active in the foreground.
 *  - Always releases AudioRecord BEFORE opening Gemini Live.
 *  - Never starts background microphone services or wake activities.
 */
export function useWakeWordLifecycle(params: {
  enabled: boolean;
  onDetected: () => void;
}): void {
  const wakeWordEnabled = useLumaVoiceSettingsStore((s) => s.wakeWordEnabled);
  const sessionActive = useLumaVoiceSettingsStore((s) => s.sessionActive);
  const setWakeWordStatus = useLumaVoiceSettingsStore((s) => s.setWakeWordStatus);
  const setSessionActive = useLumaVoiceSettingsStore((s) => s.setSessionActive);

  const engineRef = useRef<WakeWordEngine | null>(null);
  const onDetectedRef = useRef(params.onDetected);
  const appStateRef = useRef<string>(AppState.currentState || 'active');
  const activatingRef = useRef(false);
  const syncSeqRef = useRef(0);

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
    });
  }, []);

  useEffect(() => {
    if (!params.enabled || !wakeWordEnabled) {
      syncSeqRef.current += 1;
      activatingRef.current = false;
      if (engineRef.current) {
        engineRef.current.dispose();
        engineRef.current = null;
      }
      setWakeWordStatus('paused', null);
      return undefined;
    }

    const engine = engineRef.current ?? createDefaultWakeWordEngine();
    engineRef.current = engine;

    const unsubDetect = engine.onWakeWordDetected(() => {
      if (
        appStateRef.current !== 'active' ||
        activatingRef.current ||
        useLumaVoiceSettingsStore.getState().sessionActive
      ) {
        return;
      }

      activatingRef.current = true;
      syncSeqRef.current += 1;

      void (async () => {
        await engine.stopListening();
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

      // Active Gemini Live session or background state: keep wake-word mic released.
      if (activeSession || activatingRef.current || state !== 'active') {
        await engine.stopListening();
        if (seq === syncSeqRef.current) {
          setWakeWordStatus('paused', engine.getLastError());
        }
        return;
      }

      const nextStatus = await engine.startListening();
      if (seq !== syncSeqRef.current) {
        if (nextStatus === 'listening') {
          await engine.stopListening();
        }
        return;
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
  }, [params.enabled, sessionActive, setSessionActive, setWakeWordStatus, wakeWordEnabled]);

  useEffect(() => {
    return () => {
      syncSeqRef.current += 1;
      engineRef.current?.dispose();
      engineRef.current = null;
    };
  }, []);
}
