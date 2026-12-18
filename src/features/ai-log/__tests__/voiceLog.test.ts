import { Platform } from 'react-native';

import { tryParseLocalLearnedExpense } from '@/features/ai-log/magicLogApi';
import {
  buildCombinedTranscript,
  buildSpeechRecognitionOptions,
  getSavedVoiceLocale,
  mapVoiceRecognitionErrorMessage,
  saveVoiceLocale,
} from '@/features/ai-log/useVoiceLog';
import type { Category } from '@/types/finance';

const CATEGORIES: Category[] = [
  { id: 'food', name: 'Food & Dining', emoji: '🍔', color: '#0F5C55', isDefault: true },
  { id: 'transport', name: 'Transport', emoji: '🚕', color: '#3A7D76', isDefault: true },
  { id: 'income', name: 'Income', emoji: '💰', color: '#0F5C55', isDefault: true },
];

describe('voice recognition helpers and multilingual support', () => {
  it('combines finalized speech segments and interim transcripts without extra spaces', () => {
    expect(buildCombinedTranscript(['chai 40'], 'and samosa 30')).toBe('chai 40 and samosa 30');
    expect(buildCombinedTranscript(['biryani 250'], '')).toBe('biryani 250');
    expect(buildCombinedTranscript([], '   ')).toBe('');
  });

  it('configures continuous interim recognition with Indian financial biasing strings', () => {
    const originalOs = Platform.OS;
    const originalVersion = Platform.Version;

    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
    Object.defineProperty(Platform, 'Version', { value: 34, configurable: true });

    const opts34 = buildSpeechRecognitionOptions('en-IN');
    expect(opts34.lang).toBe('en-IN');
    expect(opts34.continuous).toBe(true);
    expect(opts34.interimResults).toBe(true);
    expect(opts34.volumeChangeEventOptions?.enabled).toBe(true);
    expect(opts34.contextualStrings).toContain('biryani');
    expect(opts34.contextualStrings).toContain('upi');
    expect(opts34.androidIntentOptions?.EXTRA_ENABLE_LANGUAGE_SWITCH).toBe('balanced');
    expect(opts34.androidIntentOptions?.EXTRA_LANGUAGE_SWITCH_ALLOWED_LANGUAGES).toEqual([
      'en-IN',
      'hi-IN',
    ]);

    // Must not attach API 34+ reflection extras on Android < 34
    Object.defineProperty(Platform, 'Version', { value: 31, configurable: true });
    const opts31 = buildSpeechRecognitionOptions('hi-IN');
    expect(opts31.lang).toBe('hi-IN');
    expect(opts31.androidIntentOptions).toBeUndefined();

    Object.defineProperty(Platform, 'OS', { value: originalOs, configurable: true });
    Object.defineProperty(Platform, 'Version', { value: originalVersion, configurable: true });
  });

  it('persists voice language selection between en-IN (Hinglish/English) and hi-IN (Hindi)', () => {
    saveVoiceLocale('hi-IN');
    expect(getSavedVoiceLocale()).toBe('hi-IN');
    saveVoiceLocale('en-IN');
    expect(getSavedVoiceLocale()).toBe('en-IN');
  });

  it('maps speech recognition error codes to clear user-facing guidance', () => {
    expect(mapVoiceRecognitionErrorMessage('no-speech')).toContain('tap the mic');
    expect(mapVoiceRecognitionErrorMessage('speech-timeout')).toContain('tap the mic');
    expect(mapVoiceRecognitionErrorMessage('not-allowed')).toContain('permission');
    expect(mapVoiceRecognitionErrorMessage('network')).toContain('internet');
    expect(mapVoiceRecognitionErrorMessage('busy')).toContain('busy');
    expect(mapVoiceRecognitionErrorMessage('audio-capture')).toContain('Microphone');
  });

  it('parses natural Hinglish expense phrases deterministically when merchant is known', () => {
    const now = new Date(2026, 11, 18, 12, 0, 0);
    const parsed = tryParseLocalLearnedExpense(
      'kal swiggy 280 cash',
      CATEGORIES,
      { swiggy: 'food' },
      now
    );
    expect(parsed).not.toBeNull();
    expect(parsed?.amountMajor).toBe(280);
    expect(parsed?.account).toBe('cash');
    expect(parsed?.dateIso).toBe('2026-12-17');
    expect(parsed?.categoryId).toBe('food');
  });
});
