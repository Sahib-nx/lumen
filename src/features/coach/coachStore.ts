import { create } from 'zustand';

import { appStorage } from '@/lib/storage';

export interface CoachMessage {
  id: string;
  role: 'user' | 'coach';
  text: string;
  createdAtIso: string;
  streaming?: boolean;
  errorMessage?: string;
}

const COACH_HISTORY_KEY = 'lumen:coach:history';
const MAX_PERSISTED_MESSAGES = 40;

function loadSavedHistory(): CoachMessage[] {
  const raw = appStorage.getString(COACH_HISTORY_KEY);
  if (!raw) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed
      .filter(
        (m): m is CoachMessage =>
          typeof m === 'object' &&
          m !== null &&
          typeof (m as CoachMessage).id === 'string' &&
          ((m as CoachMessage).role === 'user' || (m as CoachMessage).role === 'coach') &&
          typeof (m as CoachMessage).text === 'string'
      )
      .map((m) => ({ ...m, streaming: false }));
  } catch {
    return [];
  }
}

function saveHistory(messages: CoachMessage[]): void {
  const settled = messages
    .filter((m) => !m.streaming)
    .slice(-MAX_PERSISTED_MESSAGES);
  appStorage.setString(COACH_HISTORY_KEY, JSON.stringify(settled));
}

interface CoachStoreState {
  messages: CoachMessage[];
  appendMessage: (msg: CoachMessage) => void;
  updateMessage: (id: string, patch: Partial<CoachMessage>, persist?: boolean) => void;
  clearHistory: () => void;
}

export const useCoachStore = create<CoachStoreState>((set) => ({
  messages: loadSavedHistory(),
  appendMessage: (msg) => {
    set((state) => {
      const next = [...state.messages, msg];
      if (!msg.streaming) {
        saveHistory(next);
      }
      return { messages: next };
    });
  },
  updateMessage: (id, patch, persist = false) => {
    set((state) => {
      const next = state.messages.map((m) => (m.id === id ? { ...m, ...patch } : m));
      if (persist) {
        saveHistory(next);
      }
      return { messages: next };
    });
  },
  clearHistory: () => {
    appStorage.remove(COACH_HISTORY_KEY);
    set({ messages: [] });
  },
}));
