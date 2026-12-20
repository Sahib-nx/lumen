import { NativeEventEmitter, NativeModules, Platform } from 'react-native';

export interface StartBackgroundServiceResult {
  ok: boolean;
  errorCode?: string;
  message?: string;
}

export type BackgroundServiceStopReason =
  | 'user_action'
  | 'permission_revoked'
  | 'os_timeout'
  | 'task_removed'
  | 'background_restricted'
  | 'permission_denied'
  | 'start_failed'
  | string;

export interface LaunchLumaVoiceResult {
  ok: boolean;
  launched: boolean;
  mode?: 'direct' | 'wake_activity' | 'wake_activity_already_showing' | string;
  reason?:
    | 'unavailable'
    | 'overlay_permission_denied'
    | 'screen_locked_disabled'
    | 'launch_blocked'
    | string;
  message?: string;
}

interface NativeLumaWakeWordModule {
  startService(title?: string | null, text?: string | null): Promise<StartBackgroundServiceResult>;
  stopService(): Promise<boolean>;
  isServiceRunning(): Promise<boolean>;
  showWakeDetectedNotification(title?: string | null, body?: string | null): Promise<boolean>;
  clearWakeDetectedNotification(): void;
  isIgnoringBatteryOptimizations(): Promise<boolean>;
  openBatteryOptimizationSettings(): Promise<boolean>;
  canDrawOverlays(): Promise<boolean>;
  openOverlayPermissionSettings(): Promise<boolean>;
  isDeviceLocked(): Promise<boolean>;
  launchLumaVoiceScreen(wakeScreenOnLock: boolean): Promise<LaunchLumaVoiceResult>;
  addListener?(eventName: string): void;
  removeListeners?(count: number): void;
}

const STOPPED_EVENT = 'onLumaWakeWordStopped';

function getNativeModule(): NativeLumaWakeWordModule | null {
  if (Platform.OS !== 'android') {
    return null;
  }
  const mod = NativeModules?.LumaWakeWordModule as NativeLumaWakeWordModule | undefined;
  return mod && typeof mod.startService === 'function' ? mod : null;
}

export function isBackgroundServiceAvailable(): boolean {
  return getNativeModule() !== null;
}

export async function startBackgroundWakeWordService(options?: {
  title?: string;
  text?: string;
}): Promise<StartBackgroundServiceResult> {
  const mod = getNativeModule();
  if (!mod) {
    return {
      ok: false,
      errorCode: 'unavailable',
      message:
        'Background Hey Luma requires a rebuilt Lumen Android APK with the wake-word service.',
    };
  }
  try {
    const result = await mod.startService(options?.title ?? null, options?.text ?? null);
    return {
      ok: Boolean(result?.ok),
      errorCode: result?.errorCode,
      message: result?.message,
    };
  } catch (error: unknown) {
    return {
      ok: false,
      errorCode: 'start_failed',
      message: error instanceof Error ? error.message : 'Failed to start background listening.',
    };
  }
}

export async function stopBackgroundWakeWordService(): Promise<void> {
  const mod = getNativeModule();
  if (!mod) {
    return;
  }
  try {
    await mod.stopService();
  } catch {
    // Ignore stop errors during teardown
  }
}

export async function isBackgroundWakeWordServiceRunning(): Promise<boolean> {
  const mod = getNativeModule();
  if (!mod) {
    return false;
  }
  try {
    return Boolean(await mod.isServiceRunning());
  } catch {
    return false;
  }
}

export async function showWakeDetectedNotification(options?: {
  title?: string;
  body?: string;
}): Promise<boolean> {
  const mod = getNativeModule();
  if (!mod) {
    return false;
  }
  try {
    return Boolean(
      await mod.showWakeDetectedNotification(options?.title ?? null, options?.body ?? null)
    );
  } catch {
    return false;
  }
}

export function clearWakeDetectedNotification(): void {
  const mod = getNativeModule();
  if (!mod) {
    return;
  }
  try {
    mod.clearWakeDetectedNotification();
  } catch {
    // Ignore cancel errors
  }
}

export async function isIgnoringBatteryOptimizations(): Promise<boolean> {
  const mod = getNativeModule();
  if (!mod) {
    return false;
  }
  try {
    return Boolean(await mod.isIgnoringBatteryOptimizations());
  } catch {
    return false;
  }
}

export async function openBatteryOptimizationSettings(): Promise<boolean> {
  const mod = getNativeModule();
  if (!mod) {
    return false;
  }
  try {
    return Boolean(await mod.openBatteryOptimizationSettings());
  } catch {
    return false;
  }
}

export async function canDrawOverlays(): Promise<boolean> {
  const mod = getNativeModule();
  if (!mod || typeof mod.canDrawOverlays !== 'function') {
    return false;
  }
  try {
    return Boolean(await mod.canDrawOverlays());
  } catch {
    return false;
  }
}

export async function openOverlayPermissionSettings(): Promise<boolean> {
  const mod = getNativeModule();
  if (!mod || typeof mod.openOverlayPermissionSettings !== 'function') {
    return false;
  }
  try {
    return Boolean(await mod.openOverlayPermissionSettings());
  } catch {
    return false;
  }
}

export async function isDeviceLocked(): Promise<boolean> {
  const mod = getNativeModule();
  if (!mod || typeof mod.isDeviceLocked !== 'function') {
    return false;
  }
  try {
    return Boolean(await mod.isDeviceLocked());
  } catch {
    return false;
  }
}

export async function launchLumaVoiceScreen(options: {
  wakeScreenOnLock: boolean;
}): Promise<LaunchLumaVoiceResult> {
  const mod = getNativeModule();
  if (!mod || typeof mod.launchLumaVoiceScreen !== 'function') {
    return {
      ok: false,
      launched: false,
      reason: 'unavailable',
      message: 'Auto-open requires a rebuilt Lumen Android APK.',
    };
  }
  try {
    const res = await mod.launchLumaVoiceScreen(Boolean(options.wakeScreenOnLock));
    return {
      ok: Boolean(res?.ok),
      launched: Boolean(res?.launched),
      mode: res?.mode,
      reason: res?.reason,
      message: res?.message,
    };
  } catch (error: unknown) {
    return {
      ok: false,
      launched: false,
      reason: 'launch_blocked',
      message: error instanceof Error ? error.message : 'Failed to launch Luma voice screen.',
    };
  }
}

export function subscribeBackgroundServiceStopped(
  listener: (reason: BackgroundServiceStopReason) => void
): () => void {
  const mod = getNativeModule();
  if (!mod) {
    return () => undefined;
  }
  const emitter = new NativeEventEmitter(mod as never);
  const sub = emitter.addListener(STOPPED_EVENT, (payload?: { reason?: string }) => {
    listener(payload?.reason ?? 'unknown');
  });
  return () => {
    sub.remove();
  };
}
