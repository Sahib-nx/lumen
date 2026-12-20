import { create } from 'zustand';

import { appStorage } from '@/lib/storage';
import type { WakeWordEngineStatus } from './wakeWordTypes';

export type GeminiLiveModelId = 'gemini-live-1' | 'gemini-4-live' | 'gemini-3.8-live';
export type GeminiLiveVoiceName = 'Puck' | 'Aoede' | 'Kore' | 'Charon';

export const GEMINI_LIVE_MODEL_OPTIONS: readonly {
  id: GeminiLiveModelId;
  label: string;
}[] = [
  { id: 'gemini-live-1', label: 'Gemini Live 1 (Recommended)' },
  { id: 'gemini-4-live', label: 'Gemini 4 Live (Fallback)' },
  { id: 'gemini-3.8-live', label: 'Gemini 3.8 Live' },
];

export const GEMINI_LIVE_VOICE_OPTIONS: readonly GeminiLiveVoiceName[] = [
  'Aoede',
  'Kore',
  'Puck',
  'Charon',
];

const WAKE_WORD_ENABLED_KEY = 'lumen.luma_voice.wake_word_enabled.v1';
const BACKGROUND_WAKE_WORD_ENABLED_KEY = 'lumen.luma_voice.background_wake_word_enabled.v1';
const AUTO_OPEN_ENABLED_KEY = 'lumen.luma_voice.auto_open_enabled.v1';
const WAKE_SCREEN_ON_LOCK_KEY = 'lumen.luma_voice.wake_screen_on_lock.v1';
const LIVE_MODEL_KEY = 'lumen.luma_voice.live_model.v1';
const LIVE_VOICE_KEY = 'lumen.luma_voice.live_voice.v1';

function readWakeWordEnabled(): boolean {
  return appStorage.getBoolean(WAKE_WORD_ENABLED_KEY) === true;
}

function readBackgroundWakeWordEnabled(): boolean {
  return appStorage.getBoolean(BACKGROUND_WAKE_WORD_ENABLED_KEY) === true;
}

function readAutoOpenEnabled(): boolean {
  return appStorage.getBoolean(AUTO_OPEN_ENABLED_KEY) === true;
}

function readWakeScreenOnLockEnabled(): boolean {
  return appStorage.getBoolean(WAKE_SCREEN_ON_LOCK_KEY) === true;
}

function readLiveModel(): GeminiLiveModelId {
  const saved = appStorage.getString(LIVE_MODEL_KEY);
  if (saved === 'gemini-4-live' || saved === 'gemini-3.8-live') {
    return saved;
  }
  return 'gemini-live-1';
}

function readLiveVoice(): GeminiLiveVoiceName {
  const saved = appStorage.getString(LIVE_VOICE_KEY);
  if (saved === 'Puck' || saved === 'Aoede' || saved === 'Kore' || saved === 'Charon') {
    return saved;
  }
  return 'Aoede';
}

interface LumaVoiceSettingsState {
  wakeWordEnabled: boolean;
  backgroundWakeWordEnabled: boolean;
  autoOpenEnabled: boolean;
  wakeScreenOnLockEnabled: boolean;
  backgroundServiceActive: boolean;
  liveModel: GeminiLiveModelId;
  voiceName: GeminiLiveVoiceName;
  wakeWordStatus: WakeWordEngineStatus;
  wakeWordError: string | null;
  sessionActive: boolean;
  setWakeWordEnabled: (enabled: boolean) => void;
  setBackgroundWakeWordEnabled: (enabled: boolean) => void;
  setAutoOpenEnabled: (enabled: boolean) => void;
  setWakeScreenOnLockEnabled: (enabled: boolean) => void;
  setBackgroundServiceActive: (active: boolean) => void;
  setLiveModel: (model: GeminiLiveModelId) => void;
  setVoiceName: (voice: GeminiLiveVoiceName) => void;
  setWakeWordStatus: (status: WakeWordEngineStatus, error?: string | null) => void;
  setSessionActive: (active: boolean) => void;
}

export const useLumaVoiceSettingsStore = create<LumaVoiceSettingsState>((set) => ({
  wakeWordEnabled: readWakeWordEnabled(),
  backgroundWakeWordEnabled: readBackgroundWakeWordEnabled(),
  autoOpenEnabled: readAutoOpenEnabled(),
  wakeScreenOnLockEnabled: readWakeScreenOnLockEnabled(),
  backgroundServiceActive: false,
  liveModel: readLiveModel(),
  voiceName: readLiveVoice(),
  wakeWordStatus: 'uninitialized',
  wakeWordError: null,
  sessionActive: false,

  setWakeWordEnabled: (enabled) => {
    appStorage.setBoolean(WAKE_WORD_ENABLED_KEY, enabled);
    if (!enabled) {
      appStorage.setBoolean(BACKGROUND_WAKE_WORD_ENABLED_KEY, false);
    }
    set((state) => ({
      wakeWordEnabled: enabled,
      backgroundWakeWordEnabled: enabled ? state.backgroundWakeWordEnabled : false,
      backgroundServiceActive: enabled ? state.backgroundServiceActive : false,
      wakeWordError: null,
      wakeWordStatus: enabled ? 'uninitialized' : 'paused',
    }));
  },
  setBackgroundWakeWordEnabled: (enabled) => {
    appStorage.setBoolean(BACKGROUND_WAKE_WORD_ENABLED_KEY, enabled);
    if (enabled) {
      appStorage.setBoolean(WAKE_WORD_ENABLED_KEY, true);
    }
    set((state) => ({
      wakeWordEnabled: enabled ? true : state.wakeWordEnabled,
      backgroundWakeWordEnabled: enabled,
      backgroundServiceActive: enabled ? state.backgroundServiceActive : false,
      wakeWordError: null,
    }));
  },
  setBackgroundServiceActive: (active) => set({ backgroundServiceActive: active }),
  setAutoOpenEnabled: (enabled) => {
    appStorage.setBoolean(AUTO_OPEN_ENABLED_KEY, enabled);
    if (!enabled) {
      appStorage.setBoolean(WAKE_SCREEN_ON_LOCK_KEY, false);
    }
    set((state) => ({
      autoOpenEnabled: enabled,
      wakeScreenOnLockEnabled: enabled ? state.wakeScreenOnLockEnabled : false,
    }));
  },
  setWakeScreenOnLockEnabled: (enabled) => {
    appStorage.setBoolean(WAKE_SCREEN_ON_LOCK_KEY, enabled);
    if (enabled) {
      appStorage.setBoolean(AUTO_OPEN_ENABLED_KEY, true);
    }
    set((state) => ({
      autoOpenEnabled: enabled ? true : state.autoOpenEnabled,
      wakeScreenOnLockEnabled: enabled,
    }));
  },
  setLiveModel: (model) => {
    appStorage.setString(LIVE_MODEL_KEY, model);
    set({ liveModel: model });
  },
  setVoiceName: (voice) => {
    appStorage.setString(LIVE_VOICE_KEY, voice);
    set({ voiceName: voice });
  },
  setWakeWordStatus: (status, error = null) => set({ wakeWordStatus: status, wakeWordError: error }),
  setSessionActive: (active) => set({ sessionActive: active }),
}));
