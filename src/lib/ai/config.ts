import { appStorage } from '@/lib/storage';

/**
 * Default Gemini model for BYOK extraction, vision OCR, and coaching.
 * Reads EXPO_PUBLIC_GEMINI_MODEL from .env when set, falling back to gemini-3.5-flash-lite.
 */
export const DEFAULT_GEMINI_MODEL =
  process.env.EXPO_PUBLIC_GEMINI_MODEL?.trim() || 'gemini-3.5-flash-lite';

export const GEMINI_MODEL_OPTIONS = [
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite (Default)' },
  { id: 'gemini-3.6-flash', label: 'Gemini 3.6 Flash' },
  { id: 'gemini-2.5-flash-lite', label: 'Gemini 2.5 Flash-Lite' },
] as const;

const MODEL_OVERRIDE_KEY = 'lumen:ai:model_override';

export function getSelectedGeminiModel(): string {
  const saved = appStorage.getString(MODEL_OVERRIDE_KEY)?.trim();
  return saved && saved.length > 0 ? saved : DEFAULT_GEMINI_MODEL;
}

export function setSelectedGeminiModel(modelId: string): string {
  const clean = modelId.trim() || DEFAULT_GEMINI_MODEL;
  appStorage.setString(MODEL_OVERRIDE_KEY, clean);
  return clean;
}

export function resetSelectedGeminiModel(): void {
  appStorage.remove(MODEL_OVERRIDE_KEY);
}
