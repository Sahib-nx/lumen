import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { AppState, Linking, Platform } from 'react-native';
import {
  ExpoSpeechRecognitionModule,
  useSpeechRecognitionEvent,
  type ExpoSpeechRecognitionErrorCode,
  type ExpoSpeechRecognitionOptions,
} from 'expo-speech-recognition';

import { hapticError, hapticLight, hapticSelection } from '@/lib/haptics';
import { appStorage } from '@/lib/storage';
import { showToast } from '@/lib/toastStore';

export type VoiceLanguageMode = 'en-IN' | 'hi-IN';

const VOICE_LOCALE_KEY = 'lumen.voice.locale.v1';
const MAX_RECORDING_MS = 45_000;
const STOP_GRACE_MS = 2_500;

export const INDIAN_FINANCE_CONTEXTUAL_STRINGS = [
  'rupees',
  'paise',
  'biryani',
  'zomato',
  'swiggy',
  'uber',
  'ola',
  'rapido',
  'zepto',
  'blinkit',
  'instamart',
  'salary',
  'upi',
  'gpay',
  'phonepe',
  'paytm',
  'chai',
  'auto',
  'metro',
  'sabzi',
  'doodh',
  'kirana',
  'udhaar',
  'cash',
  'kal',
  'aaj',
];

let activeSessionOwnerId: string | null = null;

export function getSavedVoiceLocale(): VoiceLanguageMode {
  const raw = appStorage.getString(VOICE_LOCALE_KEY);
  return raw === 'hi-IN' ? 'hi-IN' : 'en-IN';
}

export function saveVoiceLocale(locale: VoiceLanguageMode): void {
  appStorage.setString(VOICE_LOCALE_KEY, locale);
}

/**
 * Normalizes and combines finalized speech segments with an optional in-flight partial transcript.
 */
export function buildCombinedTranscript(
  committedSegments: readonly string[],
  interimText: string
): string {
  const parts = [...committedSegments];
  const trimmedInterim = interimText.trim();
  if (trimmedInterim) {
    parts.push(trimmedInterim);
  }
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

/**
 * Maps native Android/iOS speech recognition error codes to clear, actionable messages.
 */
export function mapVoiceRecognitionErrorMessage(errorCode: ExpoSpeechRecognitionErrorCode): string {
  switch (errorCode) {
    case 'no-speech':
    case 'speech-timeout':
      return "Didn't catch any speech — tap the mic and speak clearly.";
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Microphone & speech permission is needed for voice input.';
    case 'network':
      return 'Speech recognition needs an internet connection or offline language pack.';
    case 'language-not-supported':
      return 'Selected speech language is unavailable on this device. Try English (India).';
    case 'audio-capture':
      return 'Microphone is unavailable right now. Check if another app is using it.';
    case 'busy':
    case 'too-many-requests':
      return 'Voice recognizer is busy. Wait a second and tap the mic again.';
    case 'interrupted':
      return 'Voice recording was interrupted.';
    default:
      return 'Voice recognition hit a snag. Try again or type instead.';
  }
}

export function buildSpeechRecognitionOptions(
  locale: VoiceLanguageMode
): ExpoSpeechRecognitionOptions {
  const isAndroid34Plus =
    Platform.OS === 'android' &&
    typeof Platform.Version === 'number' &&
    Platform.Version >= 34;

  const options: ExpoSpeechRecognitionOptions = {
    lang: locale,
    interimResults: true,
    continuous: true,
    maxAlternatives: 3,
    addsPunctuation: true,
    androidAudioFocus: true,
    contextualStrings: INDIAN_FINANCE_CONTEXTUAL_STRINGS,
    volumeChangeEventOptions: {
      enabled: true,
      intervalMillis: 100,
    },
  };

  if (isAndroid34Plus) {
    options.androidIntentOptions = {
      EXTRA_ENABLE_LANGUAGE_DETECTION: true,
      EXTRA_ENABLE_LANGUAGE_SWITCH: 'balanced',
      EXTRA_LANGUAGE_DETECTION_ALLOWED_LANGUAGES: ['en-IN', 'hi-IN'],
      EXTRA_LANGUAGE_SWITCH_ALLOWED_LANGUAGES: ['en-IN', 'hi-IN'],
    };
  }

  return options;
}

export interface UseVoiceLogOptions {
  onFinalTranscript: (transcript: string) => void;
}

export interface UseVoiceLogResult {
  listening: boolean;
  stopping: boolean;
  transcript: string;
  volumeNormalized: number;
  locale: VoiceLanguageMode;
  setLocale: (next: VoiceLanguageMode) => void;
  startListening: () => Promise<void>;
  stopListening: () => void;
  cancelListening: () => void;
  toggleListening: () => Promise<void>;
}

/**
 * Toggle-to-talk voice recognition hook powered by expo-speech-recognition.
 * Isolates events per mounted hook instance and supports English, Hindi, and Hinglish.
 */
export function useVoiceLog({ onFinalTranscript }: UseVoiceLogOptions): UseVoiceLogResult {
  const ownerId = useId();
  const [listening, setListening] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [volumeNormalized, setVolumeNormalized] = useState(0.2);
  const [locale, setLocaleState] = useState<VoiceLanguageMode>(() => getSavedVoiceLocale());

  const onFinalRef = useRef(onFinalTranscript);
  useEffect(() => {
    onFinalRef.current = onFinalTranscript;
  }, [onFinalTranscript]);

  const committedSegmentsRef = useRef<string[]>([]);
  const interimTextRef = useRef('');
  const dispatchedRef = useRef(false);
  const abortedRef = useRef(false);
  const errorShownRef = useRef(false);
  const startingRef = useRef(false);
  const listeningRef = useRef(false);
  const stoppingRef = useRef(false);
  const maxTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stopGraceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimers = useCallback(() => {
    if (maxTimerRef.current) {
      clearTimeout(maxTimerRef.current);
      maxTimerRef.current = null;
    }
    if (stopGraceTimerRef.current) {
      clearTimeout(stopGraceTimerRef.current);
      stopGraceTimerRef.current = null;
    }
  }, []);

  const resetSessionState = useCallback(() => {
    clearTimers();
    if (activeSessionOwnerId === ownerId) {
      activeSessionOwnerId = null;
    }
    startingRef.current = false;
    listeningRef.current = false;
    stoppingRef.current = false;
    setListening(false);
    setStopping(false);
    setVolumeNormalized(0.15);
  }, [clearTimers, ownerId]);

  const finalizeSession = useCallback(
    (showEmptyFeedback: boolean) => {
      const combined = buildCombinedTranscript(
        committedSegmentsRef.current,
        interimTextRef.current
      );
      const wasAborted = abortedRef.current;
      const alreadyDispatched = dispatchedRef.current;
      const hadError = errorShownRef.current;

      resetSessionState();

      if (wasAborted || alreadyDispatched) {
        return;
      }

      if (combined.length > 0) {
        dispatchedRef.current = true;
        setTranscript(combined);
        onFinalRef.current(combined);
        return;
      }

      if (showEmptyFeedback && !hadError) {
        showToast({
          message: "Didn't hear anything — tap the mic and speak clearly.",
          variant: 'info',
        });
      }
    },
    [resetSessionState]
  );

  const setLocale = useCallback((next: VoiceLanguageMode) => {
    saveVoiceLocale(next);
    setLocaleState(next);
  }, []);

  useSpeechRecognitionEvent('start', () => {
    if (activeSessionOwnerId !== ownerId) return;
    dispatchedRef.current = false;
    abortedRef.current = false;
    errorShownRef.current = false;
    committedSegmentsRef.current = [];
    interimTextRef.current = '';
    startingRef.current = false;
    listeningRef.current = true;
    stoppingRef.current = false;
    setTranscript('');
    setListening(true);
    setStopping(false);
  });

  useSpeechRecognitionEvent('volumechange', (event) => {
    if (activeSessionOwnerId !== ownerId) return;
    const normalized = Math.min(1, Math.max(0.12, (event.value + 2) / 10));
    setVolumeNormalized(normalized);
  });

  useSpeechRecognitionEvent('result', (event) => {
    if (activeSessionOwnerId !== ownerId) return;
    const text = event.results[0]?.transcript?.trim() ?? '';
    if (!text) {
      return;
    }

    if (event.isFinal) {
      const last = committedSegmentsRef.current[committedSegmentsRef.current.length - 1];
      if (last !== text) {
        committedSegmentsRef.current = [...committedSegmentsRef.current, text];
      }
      interimTextRef.current = '';
    } else {
      interimTextRef.current = text;
    }

    const combined = buildCombinedTranscript(committedSegmentsRef.current, interimTextRef.current);
    setTranscript(combined);
  });

  useSpeechRecognitionEvent('end', () => {
    if (activeSessionOwnerId !== ownerId) return;
    finalizeSession(true);
  });

  useSpeechRecognitionEvent('error', (event) => {
    if (activeSessionOwnerId !== ownerId) return;

    if (event.error === 'aborted') {
      abortedRef.current = true;
      resetSessionState();
      return;
    }

    const partial = buildCombinedTranscript(committedSegmentsRef.current, interimTextRef.current);
    if (
      partial.length > 0 &&
      (event.error === 'no-speech' || event.error === 'speech-timeout')
    ) {
      finalizeSession(false);
      return;
    }

    errorShownRef.current = true;
    void hapticError();
    const message = mapVoiceRecognitionErrorMessage(event.error);
    if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
      showToast({
        message,
        variant: 'danger',
        actionLabel: 'Settings',
        onAction: () => {
          void Linking.openSettings();
        },
      });
    } else {
      showToast({ message, variant: 'danger' });
    }
    resetSessionState();
  });

  const cancelListening = useCallback(() => {
    if (activeSessionOwnerId !== ownerId && !listeningRef.current && !startingRef.current) {
      return;
    }
    abortedRef.current = true;
    resetSessionState();
    setTranscript('');
    try {
      ExpoSpeechRecognitionModule.abort();
    } catch {
      // Ignore native abort cleanup issues
    }
  }, [ownerId, resetSessionState]);

  const stopListening = useCallback(() => {
    if (activeSessionOwnerId !== ownerId || !listeningRef.current || stoppingRef.current) {
      return;
    }
    void hapticLight();
    stoppingRef.current = true;
    setStopping(true);

    if (maxTimerRef.current) {
      clearTimeout(maxTimerRef.current);
      maxTimerRef.current = null;
    }

    stopGraceTimerRef.current = setTimeout(() => {
      if (activeSessionOwnerId !== ownerId) return;
      try {
        ExpoSpeechRecognitionModule.abort();
      } catch {
        // Ignore
      }
      finalizeSession(true);
    }, STOP_GRACE_MS);

    try {
      ExpoSpeechRecognitionModule.stop();
    } catch {
      finalizeSession(true);
    }
  }, [finalizeSession, ownerId]);

  const startListening = useCallback(async () => {
    if (startingRef.current || listeningRef.current || stoppingRef.current) {
      return;
    }

    startingRef.current = true;
    try {
      if (
        typeof ExpoSpeechRecognitionModule.isRecognitionAvailable === 'function' &&
        !ExpoSpeechRecognitionModule.isRecognitionAvailable()
      ) {
        startingRef.current = false;
        void hapticError();
        showToast({
          message: 'Speech recognition service is unavailable on this device.',
          variant: 'danger',
        });
        return;
      }

      const existingPerm =
        typeof ExpoSpeechRecognitionModule.getPermissionsAsync === 'function'
          ? await ExpoSpeechRecognitionModule.getPermissionsAsync()
          : null;

      const perm = existingPerm?.granted
        ? existingPerm
        : await ExpoSpeechRecognitionModule.requestPermissionsAsync();

      if (!perm.granted) {
        startingRef.current = false;
        void hapticError();
        showToast({
          message: 'Allow microphone & speech permission in Settings to use voice input.',
          variant: 'danger',
          actionLabel: perm.canAskAgain === false ? 'Settings' : undefined,
          onAction: perm.canAskAgain === false ? () => void Linking.openSettings() : undefined,
        });
        return;
      }

      if (activeSessionOwnerId && activeSessionOwnerId !== ownerId) {
        try {
          ExpoSpeechRecognitionModule.abort();
        } catch {
          // Ignore previous session abort
        }
      }

      activeSessionOwnerId = ownerId;
      dispatchedRef.current = false;
      abortedRef.current = false;
      errorShownRef.current = false;
      committedSegmentsRef.current = [];
      interimTextRef.current = '';
      listeningRef.current = true;
      stoppingRef.current = false;
      setTranscript('');
      setListening(true);
      setStopping(false);

      void hapticSelection();
      clearTimers();
      maxTimerRef.current = setTimeout(() => {
        stopListening();
      }, MAX_RECORDING_MS);

      ExpoSpeechRecognitionModule.start(buildSpeechRecognitionOptions(locale));
    } catch {
      resetSessionState();
      void hapticError();
      showToast({
        message: 'Speech recognizer unavailable on this device right now.',
        variant: 'danger',
      });
    }
  }, [clearTimers, locale, ownerId, resetSessionState, stopListening]);

  const toggleListening = useCallback(async () => {
    if (listeningRef.current || startingRef.current) {
      stopListening();
      return;
    }
    await startListening();
  }, [startListening, stopListening]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (
        (nextState === 'background' || nextState === 'inactive') &&
        (listeningRef.current || startingRef.current)
      ) {
        cancelListening();
      }
    });
    return () => {
      subscription.remove();
    };
  }, [cancelListening]);

  useEffect(() => {
    return () => {
      if (activeSessionOwnerId === ownerId) {
        clearTimers();
        activeSessionOwnerId = null;
        try {
          ExpoSpeechRecognitionModule.abort();
        } catch {
          // Ignore unmount abort
        }
      }
    };
  }, [clearTimers, ownerId]);

  return {
    listening,
    stopping,
    transcript,
    volumeNormalized,
    locale,
    setLocale,
    startListening,
    stopListening,
    cancelListening,
    toggleListening,
  };
}
