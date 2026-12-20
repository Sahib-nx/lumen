import { Platform } from 'react-native';

import {
  canDrawOverlays,
  isBackgroundServiceAvailable,
  isDeviceLocked,
  isIgnoringBatteryOptimizations,
  launchLumaVoiceScreen,
  showWakeDetectedNotification,
  startBackgroundWakeWordService,
  stopBackgroundWakeWordService,
} from '../lumaWakeWordService';
import { useLumaVoiceSettingsStore } from '../lumaVoiceSettingsStore';
import { registerWakeWordReleaseHook, releaseWakeWordAudio } from '../wakeWordCoordinator';

describe('Stage 3 — background wake-word bridge, store, and coordinator', () => {
  beforeEach(() => {
    useLumaVoiceSettingsStore.setState({
      wakeWordEnabled: false,
      backgroundWakeWordEnabled: false,
      autoOpenEnabled: false,
      wakeScreenOnLockEnabled: false,
      backgroundServiceActive: false,
      wakeWordStatus: 'uninitialized',
      wakeWordError: null,
      sessionActive: false,
    });
  });

  it('defaults background wake-word listening to false and enforces coupling when disabling wake word', () => {
    const store = useLumaVoiceSettingsStore.getState();
    expect(store.backgroundWakeWordEnabled).toBe(false);
    expect(store.backgroundServiceActive).toBe(false);

    // Enabling background mode automatically turns on wakeWordEnabled
    store.setBackgroundWakeWordEnabled(true);
    expect(useLumaVoiceSettingsStore.getState().wakeWordEnabled).toBe(true);
    expect(useLumaVoiceSettingsStore.getState().backgroundWakeWordEnabled).toBe(true);

    store.setBackgroundServiceActive(true);
    expect(useLumaVoiceSettingsStore.getState().backgroundServiceActive).toBe(true);

    // Disabling wakeWordEnabled completely also clears background flags
    store.setWakeWordEnabled(false);
    const after = useLumaVoiceSettingsStore.getState();
    expect(after.wakeWordEnabled).toBe(false);
    expect(after.backgroundWakeWordEnabled).toBe(false);
    expect(after.backgroundServiceActive).toBe(false);
    expect(after.wakeWordStatus).toBe('paused');
  });

  it('fails closed gracefully when native LumaWakeWordModule is unavailable', async () => {
    expect(Platform.OS).toBeDefined();
    expect(isBackgroundServiceAvailable()).toBe(false);

    const startRes = await startBackgroundWakeWordService();
    expect(startRes.ok).toBe(false);
    expect(startRes.errorCode).toBe('unavailable');

    await expect(stopBackgroundWakeWordService()).resolves.toBeUndefined();
    await expect(showWakeDetectedNotification()).resolves.toBe(false);
    await expect(isIgnoringBatteryOptimizations()).resolves.toBe(false);
    await expect(canDrawOverlays()).resolves.toBe(false);
    await expect(isDeviceLocked()).resolves.toBe(false);
    await expect(launchLumaVoiceScreen({ wakeScreenOnLock: true })).resolves.toMatchObject({
      ok: false,
      launched: false,
      reason: 'unavailable',
    });
  });

  it('couples autoOpenEnabled and wakeScreenOnLockEnabled safely', () => {
    const store = useLumaVoiceSettingsStore.getState();
    expect(store.autoOpenEnabled).toBe(false);
    expect(store.wakeScreenOnLockEnabled).toBe(false);

    // Enabling lock-screen wake automatically turns on autoOpenEnabled
    store.setWakeScreenOnLockEnabled(true);
    expect(useLumaVoiceSettingsStore.getState().autoOpenEnabled).toBe(true);
    expect(useLumaVoiceSettingsStore.getState().wakeScreenOnLockEnabled).toBe(true);

    // Disabling autoOpenEnabled also turns off lock-screen wake
    store.setAutoOpenEnabled(false);
    expect(useLumaVoiceSettingsStore.getState().autoOpenEnabled).toBe(false);
    expect(useLumaVoiceSettingsStore.getState().wakeScreenOnLockEnabled).toBe(false);
  });

  it('serializes wake-word AudioRecord release via wakeWordCoordinator with single-flight semantics', async () => {
    let calls = 0;
    let resolveRelease: (() => void) | null = null;

    const unregister = registerWakeWordReleaseHook(async () => {
      calls += 1;
      await new Promise<void>((resolve) => {
        resolveRelease = resolve;
      });
    });

    const p1 = releaseWakeWordAudio();
    const p2 = releaseWakeWordAudio();
    expect(calls).toBe(1);

    resolveRelease!();
    await Promise.all([p1, p2]);

    // After unregistering, release is a safe no-op
    unregister();
    await releaseWakeWordAudio();
    expect(calls).toBe(1);
  });

  it('swallows release hook errors cleanly so LumaVoiceScreen cannot hang on teardown', async () => {
    const unregister = registerWakeWordReleaseHook(async () => {
      throw new Error('AudioRecord already closed');
    });
    await expect(releaseWakeWordAudio()).resolves.toBeUndefined();
    unregister();
  });
});
