import { useLumaVoiceSettingsStore } from '../lumaVoiceSettingsStore';
import { registerWakeWordReleaseHook, releaseWakeWordAudio } from '../wakeWordCoordinator';

describe('Foreground wake-word coordinator and settings store', () => {
  beforeEach(() => {
    useLumaVoiceSettingsStore.setState({
      wakeWordEnabled: false,
      wakeWordStatus: 'uninitialized',
      wakeWordError: null,
      sessionActive: false,
    });
  });

  it('toggles foreground wake-word preference cleanly', () => {
    const store = useLumaVoiceSettingsStore.getState();
    store.setWakeWordEnabled(true);
    expect(useLumaVoiceSettingsStore.getState().wakeWordEnabled).toBe(true);
    expect(useLumaVoiceSettingsStore.getState().wakeWordStatus).toBe('uninitialized');

    store.setWakeWordEnabled(false);
    expect(useLumaVoiceSettingsStore.getState().wakeWordEnabled).toBe(false);
    expect(useLumaVoiceSettingsStore.getState().wakeWordStatus).toBe('paused');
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
