import type { LumaVisualState } from '../lumaVoiceSessionManager';

export type LumaOrbState =
  | 'idle'
  | 'connecting'
  | 'listening'
  | 'thinking'
  | 'talking'
  | 'interrupted'
  | 'muted'
  | 'error';

export type LumaOrbOutgoingMessage =
  | { type: 'state'; state: LumaOrbState; label?: string }
  | { type: 'level'; level: number }
  | { type: 'pause'; paused: boolean };

export type LumaOrbIncomingMessage =
  | { type: 'ready' }
  | { type: 'webgl_error'; message: string };

export function mapSessionToOrbState(
  visualState: LumaVisualState,
  muted: boolean
): { state: LumaOrbState; label: string } {
  if (visualState === 'error') {
    return { state: 'error', label: 'Paused' };
  }
  if (visualState === 'luma_speaking') {
    return { state: 'talking', label: 'Speaking' };
  }
  if (visualState === 'connecting') {
    return { state: 'connecting', label: 'Connecting' };
  }
  if (visualState === 'thinking') {
    return { state: 'thinking', label: 'Thinking' };
  }
  if (visualState === 'interrupted') {
    return { state: 'interrupted', label: 'Listening' };
  }
  if (muted) {
    return { state: 'muted', label: 'Muted' };
  }
  if (visualState === 'user_speaking' || visualState === 'listening') {
    return { state: 'listening', label: 'Listening' };
  }
  return { state: 'idle', label: 'Idle' };
}

export function buildOrbInjectScript(msg: LumaOrbOutgoingMessage): string {
  const payload = JSON.stringify(msg);
  return `window.lumaOrb && window.lumaOrb.receive(${payload}); true;`;
}

export function parseOrbIncomingMessage(raw: string): LumaOrbIncomingMessage | null {
  try {
    const parsed = JSON.parse(raw) as Partial<LumaOrbIncomingMessage>;
    if (parsed.type === 'ready') {
      return { type: 'ready' };
    }
    if (parsed.type === 'webgl_error' && typeof parsed.message === 'string') {
      return { type: 'webgl_error', message: parsed.message };
    }
    return null;
  } catch {
    return null;
  }
}

export interface OrbLevelThrottle {
  shouldSend: (level: number, nowMs: number) => { send: boolean; value: number };
  reset: () => void;
}

/**
 * Throttles high-frequency RMS updates to ~30 Hz and drops imperceptible jitter
 * while always letting true silence (0) pass through immediately.
 */
export function createOrbLevelThrottle(
  minIntervalMs = 33,
  minDelta = 0.015
): OrbLevelThrottle {
  let lastSentMs = -Infinity;
  let lastSentValue = -1;

  return {
    shouldSend(rawLevel: number, nowMs: number) {
      const value = Math.max(0, Math.min(1, Number.isFinite(rawLevel) ? rawLevel : 0));
      const isResetToZero = value === 0 && lastSentValue !== 0;
      if (!isResetToZero && nowMs - lastSentMs < minIntervalMs) {
        return { send: false, value };
      }
      if (!isResetToZero && Math.abs(value - lastSentValue) < minDelta) {
        return { send: false, value };
      }
      lastSentMs = nowMs;
      lastSentValue = value;
      return { send: true, value };
    },
    reset() {
      lastSentMs = -Infinity;
      lastSentValue = -1;
    },
  };
}
