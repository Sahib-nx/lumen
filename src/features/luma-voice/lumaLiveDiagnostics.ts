import { appStorage } from '@/lib/storage';

import type { GeminiLiveErrorKind, GeminiLiveUsageMetadata } from './geminiLiveClient';

const DIAGNOSTICS_STORAGE_KEY = 'lumen.luma_live.diagnostics.v1';
/** Bounded retention: only the most recent sessions are kept. */
export const MAX_LIVE_DIAGNOSTIC_SESSIONS = 30;
const MAX_TEXT_FIELD_LENGTH = 200;
const API_KEY_PATTERN = /AIza[A-Za-z0-9_-]{10,}/g;

/**
 * Honest usage snapshot: `null` means the API never reported the field in any
 * server frame. Missing metadata must never be shown as zero usage.
 */
export interface LumaLiveUsageRecord {
  usageFramesReceived: number;
  lastUsageFrameAt: number | null;
  inputTokenCount: number | null;
  outputTokenCount: number | null;
  totalTokenCount: number | null;
  cachedContentTokenCount: number | null;
  toolUsePromptTokenCount: number | null;
  thoughtsTokenCount: number | null;
  inputAudioTokenCount: number | null;
  inputTextTokenCount: number | null;
  outputAudioTokenCount: number | null;
  outputTextTokenCount: number | null;
}

export interface LumaLiveErrorEvent {
  at: number;
  kind: string;
  message: string;
}

export interface LumaLiveSessionDiagnostic {
  sessionId: string;
  startedAt: number;
  endedAt: number | null;
  durationMs: number | null;
  setupCompleted: boolean;
  reconnectionAttempts: number;
  userTurnCount: number;
  assistantTurnCount: number;
  toolCallCount: number;
  usage: LumaLiveUsageRecord;
  errors: LumaLiveErrorEvent[];
  quotaErrorCount: number;
  disconnect: {
    byClient: boolean;
    code: number | null;
    reason: string;
  } | null;
}

export type LumaLiveDiagnosticSink = (record: LumaLiveSessionDiagnostic) => void;

function sanitizeDiagnosticText(raw: string): string {
  return raw.slice(0, MAX_TEXT_FIELD_LENGTH).replace(API_KEY_PATTERN, '[redacted]');
}

function emptyUsageRecord(): LumaLiveUsageRecord {
  return {
    usageFramesReceived: 0,
    lastUsageFrameAt: null,
    inputTokenCount: null,
    outputTokenCount: null,
    totalTokenCount: null,
    cachedContentTokenCount: null,
    toolUsePromptTokenCount: null,
    thoughtsTokenCount: null,
    inputAudioTokenCount: null,
    inputTextTokenCount: null,
    outputAudioTokenCount: null,
    outputTextTokenCount: null,
  };
}

function readStoredDiagnostics(): LumaLiveSessionDiagnostic[] {
  const serialized = appStorage.getString(DIAGNOSTICS_STORAGE_KEY);
  if (!serialized) {
    return [];
  }
  try {
    const parsed = JSON.parse(serialized) as unknown;
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter(
      (item): item is LumaLiveSessionDiagnostic =>
        Boolean(item) && typeof (item as LumaLiveSessionDiagnostic).sessionId === 'string'
    );
  } catch {
    appStorage.remove(DIAGNOSTICS_STORAGE_KEY);
    return [];
  }
}

/** Persists one finished session record, keeping storage bounded. */
export function appendLumaLiveSessionDiagnostic(
  record: LumaLiveSessionDiagnostic
): LumaLiveSessionDiagnostic[] {
  const next = [...readStoredDiagnostics(), record].slice(-MAX_LIVE_DIAGNOSTIC_SESSIONS);
  appStorage.setString(DIAGNOSTICS_STORAGE_KEY, JSON.stringify(next));
  return next;
}

export function listLumaLiveSessionDiagnostics(): LumaLiveSessionDiagnostic[] {
  return readStoredDiagnostics();
}

export function clearLumaLiveSessionDiagnostics(): void {
  appStorage.remove(DIAGNOSTICS_STORAGE_KEY);
}

/**
 * Tracks one Gemini Live session's counters, timestamps, errors, and any
 * server-reported usage metadata. Holds no transcripts and no raw audio.
 */
export class LumaLiveDiagnosticsCollector {
  private readonly sink: LumaLiveDiagnosticSink;
  private readonly record: LumaLiveSessionDiagnostic;
  private finished = false;

  constructor(sink: LumaLiveDiagnosticSink, sessionId: string, now = Date.now()) {
    this.sink = sink;
    this.record = {
      sessionId,
      startedAt: now,
      endedAt: null,
      durationMs: null,
      setupCompleted: false,
      reconnectionAttempts: 0,
      userTurnCount: 0,
      assistantTurnCount: 0,
      toolCallCount: 0,
      usage: emptyUsageRecord(),
      errors: [],
      quotaErrorCount: 0,
      disconnect: null,
    };
  }

  onSetupComplete(): void {
    if (this.finished) return;
    this.record.setupCompleted = true;
  }

  onReconnectAttempt(): void {
    if (this.finished) return;
    this.record.reconnectionAttempts += 1;
  }

  onUsageMetadata(usage: GeminiLiveUsageMetadata, now = Date.now()): void {
    if (this.finished) return;
    this.record.usage.usageFramesReceived += 1;
    this.record.usage.lastUsageFrameAt = now;
    const fields: (keyof GeminiLiveUsageMetadata)[] = [
      'inputTokenCount',
      'outputTokenCount',
      'totalTokenCount',
      'cachedContentTokenCount',
      'toolUsePromptTokenCount',
      'thoughtsTokenCount',
      'inputAudioTokenCount',
      'inputTextTokenCount',
      'outputAudioTokenCount',
      'outputTextTokenCount',
    ];
    for (const field of fields) {
      const value = usage[field];
      if (value !== null) {
        this.record.usage[field] = value;
      }
    }
  }

  onUserTurn(): void {
    if (this.finished) return;
    this.record.userTurnCount += 1;
  }

  onAssistantTurn(): void {
    if (this.finished) return;
    this.record.assistantTurnCount += 1;
  }

  onToolCalls(count: number): void {
    if (this.finished || count <= 0) return;
    this.record.toolCallCount += count;
  }

  onError(kind: GeminiLiveErrorKind | 'permission' | 'offline', message: string, now = Date.now()): void {
    if (this.finished) return;
    this.record.errors.push({
      at: now,
      kind,
      message: sanitizeDiagnosticText(message),
    });
    if (kind === 'quota') {
      this.record.quotaErrorCount += 1;
    }
  }

  onDisconnect(params: {
    byClient: boolean;
    code: number | null;
    reason: string;
  }): void {
    // First disconnect wins: a network close must not be overwritten by the
    // subsequent user-initiated teardown of the same session.
    if (this.finished || this.record.disconnect !== null) return;
    this.record.disconnect = {
      byClient: params.byClient,
      code: params.code,
      reason: sanitizeDiagnosticText(params.reason),
    };
  }

  /** Finalizes and persists the record exactly once. */
  finish(now = Date.now()): LumaLiveSessionDiagnostic {
    if (!this.finished) {
      this.finished = true;
      this.record.endedAt = now;
      this.record.durationMs = now - this.record.startedAt;
      this.sink(this.record);
    }
    return this.record;
  }

  isFinished(): boolean {
    return this.finished;
  }
}
