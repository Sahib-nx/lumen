import { useCallback, useRef, useState } from 'react';
import {
  ExpoSpeechRecognitionModule,
  useSpeechRecognitionEvent,
} from 'expo-speech-recognition';

import { hapticError, hapticLight, hapticSelection } from '@/lib/haptics';
import { showToast } from '@/lib/toastStore';

export interface UseVoiceLogOptions {
  onFinalTranscript: (transcript: string) => void;
}

export interface UseVoiceLogResult {
  listening: boolean;
  transcript: string;
  volumeNormalized: number;
  startListening: () => Promise<void>;
  stopListening: () => void;
}

/**
 * Hold-to-speak voice expense hook powered by expo-speech-recognition.
 */
export function useVoiceLog({ onFinalTranscript }: UseVoiceLogOptions): UseVoiceLogResult {
  const [listening, setListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [volumeNormalized, setVolumeNormalized] = useState(0.2);
  const latestTranscriptRef = useRef('');
  const dispatchedRef = useRef(false);

  useSpeechRecognitionEvent('start', () => {
    dispatchedRef.current = false;
    latestTranscriptRef.current = '';
    setTranscript('');
    setListening(true);
  });

  useSpeechRecognitionEvent('volumechange', (event) => {
    // Android delivers roughly -2..10 dB scale. Normalize to 0..1.
    const normalized = Math.min(1, Math.max(0.12, (event.value + 2) / 10));
    setVolumeNormalized(normalized);
  });

  useSpeechRecognitionEvent('result', (event) => {
    const text = event.results[0]?.transcript?.trim() ?? '';
    if (!text) {
      return;
    }
    latestTranscriptRef.current = text;
    setTranscript(text);

    if (event.isFinal && !dispatchedRef.current) {
      dispatchedRef.current = true;
      setListening(false);
      onFinalTranscript(text);
    }
  });

  useSpeechRecognitionEvent('end', () => {
    setListening(false);
    setVolumeNormalized(0.15);
    const pendingText = latestTranscriptRef.current.trim();
    if (pendingText && !dispatchedRef.current) {
      dispatchedRef.current = true;
      onFinalTranscript(pendingText);
    }
  });

  useSpeechRecognitionEvent('error', (event) => {
    setListening(false);
    setVolumeNormalized(0.15);
    if (event.error === 'aborted') {
      return;
    }
    void hapticError();
    const message =
      event.error === 'no-speech' || event.error === 'speech-timeout'
        ? "Didn't catch that — hold the mic and speak clearly."
        : event.error === 'not-allowed'
          ? 'Microphone permission is needed for voice logging.'
          : 'Voice recognition hit a snag. Try again or type your expense.';
    showToast({ message, variant: 'danger' });
  });

  const startListening = useCallback(async () => {
    try {
      const perm = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
      if (!perm.granted) {
        void hapticError();
        showToast({
          message: 'Allow microphone & speech permission in Settings to use Voice Log.',
          variant: 'danger',
        });
        return;
      }

      void hapticSelection();
      ExpoSpeechRecognitionModule.start({
        lang: 'en-IN',
        interimResults: true,
        continuous: false,
        contextualStrings: ['biryani', 'zomato', 'swiggy', 'uber', 'ola', 'salary', 'upi', 'chai'],
      });
    } catch {
      void hapticError();
      showToast({
        message: 'Speech recognizer unavailable on this device right now.',
        variant: 'danger',
      });
    }
  }, []);

  const stopListening = useCallback(() => {
    void hapticLight();
    try {
      ExpoSpeechRecognitionModule.stop();
    } catch {
      setListening(false);
    }
  }, []);

  return {
    listening,
    transcript,
    volumeNormalized,
    startListening,
    stopListening,
  };
}
