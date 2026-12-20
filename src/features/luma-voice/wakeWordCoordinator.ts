type ReleaseHook = () => Promise<void>;

let activeReleaseHook: ReleaseHook | null = null;
let inFlightRelease: Promise<void> | null = null;

/**
 * Registers the active wake-word lifecycle's AudioRecord release callback so
 * LumaVoiceScreen can always await a clean microphone handoff even when opened
 * directly from a background or lock-screen wake notification.
 */
export function registerWakeWordReleaseHook(hook: ReleaseHook | null): () => void {
  activeReleaseHook = hook;
  return () => {
    if (activeReleaseHook === hook) {
      activeReleaseHook = null;
    }
  };
}

/**
 * Guarantees wake-word capture and foreground service are stopped before Gemini
 * Live opens AudioRecorder, avoiding duplicate microphone pipelines.
 */
export async function releaseWakeWordAudio(): Promise<void> {
  const hook = activeReleaseHook;
  if (!hook) {
    return;
  }
  if (!inFlightRelease) {
    let promise: Promise<void>;
    try {
      promise = Promise.resolve(hook());
    } catch {
      promise = Promise.resolve();
    }
    inFlightRelease = promise
      .catch(() => undefined)
      .finally(() => {
        inFlightRelease = null;
      });
  }
  await inFlightRelease;
}
