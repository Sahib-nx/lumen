import NetInfo from '@react-native-community/netinfo';
import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import { z } from 'zod';

import { appStorage } from '@/lib/storage';
import {
  fetchWithTimeout,
  RequestAbortedError,
  TimeoutError,
  withTimeout,
} from '@/lib/utils/network';

const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
const MANIFEST_TIMEOUT_MS = 10_000;
const MANIFEST_MAX_TRIES = 2;
const OTA_CHECK_TIMEOUT_MS = 10_000;
const OTA_FETCH_TIMEOUT_MS = 20_000;

const LAST_CHECK_KEY = 'lumen.updater.last_check_ms.v1';
const LAST_OTA_ID_KEY = 'lumen.updater.last_seen_update_id.v1';
export const DEFAULT_MANIFEST_URL =
  'https://github.com/Sahib-nx/lumen/releases/latest/download/latest.json';

export class UpdateCheckOfflineError extends Error {
  constructor(message = "You're offline. Connect to the internet to check for updates.") {
    super(message);
    this.name = 'UpdateCheckOfflineError';
  }
}

export type ManifestErrorKind =
  | 'timeout'
  | 'http_error'
  | 'malformed_manifest'
  | 'network_error';

export class ManifestCheckError extends Error {
  readonly kind: ManifestErrorKind;
  readonly status?: number;

  constructor(kind: ManifestErrorKind, message: string, status?: number) {
    super(message);
    this.name = 'ManifestCheckError';
    this.kind = kind;
    this.status = status;
  }
}

export const LatestManifestSchema = z.object({
  version: z.string().trim().min(1),
  versionCode: z.number().int().positive(),
  minSupportedVersionCode: z.number().int().positive(),
  apkUrl: z.string().trim().url(),
  notes: z.string(),
});

export type LatestManifest = z.infer<typeof LatestManifestSchema>;

export type UpdateCheckStatus = 'up_to_date' | 'optional_update' | 'forced_update';

export interface InstalledVersionInfo {
  version: string;
  versionCode: number;
}

export function getInstalledVersionInfo(): InstalledVersionInfo {
  const version = Constants.expoConfig?.version ?? '1.0.0';
  const configuredCode = Constants.expoConfig?.android?.versionCode;
  if (typeof configuredCode === 'number' && configuredCode > 0) {
    return { version, versionCode: configuredCode };
  }
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(version);
  if (match) {
    return {
      version,
      versionCode: Number(match[1]) * 10000 + Number(match[2]) * 100 + Number(match[3]),
    };
  }
  return { version, versionCode: 10000 };
}

export function getLatestManifestUrl(): string {
  const configured = process.env.EXPO_PUBLIC_LATEST_MANIFEST_URL?.trim();
  return configured && configured.length > 0 ? configured : DEFAULT_MANIFEST_URL;
}

export function compareManifestWithInstalled(
  installedVersionCode: number,
  manifest: LatestManifest
): UpdateCheckStatus {
  if (installedVersionCode < manifest.minSupportedVersionCode) {
    return 'forced_update';
  }
  if (manifest.versionCode > installedVersionCode) {
    return 'optional_update';
  }
  return 'up_to_date';
}

export function shouldRunScheduledUpdateCheck(nowMs: number = Date.now()): boolean {
  const raw = appStorage.getString(LAST_CHECK_KEY);
  if (!raw) return true;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return true;
  return nowMs - parsed >= CHECK_INTERVAL_MS;
}

export function markUpdateCheckRun(nowMs: number = Date.now()): void {
  appStorage.setString(LAST_CHECK_KEY, String(nowMs));
}

function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(new RequestAbortedError());
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      if (signal) {
        signal.removeEventListener('abort', onAbort);
      }
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new RequestAbortedError());
    };
    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }
  });
}

async function parseManifestPayload(response: Response): Promise<unknown> {
  if (typeof response.text === 'function') {
    const raw = await withTimeout(
      response.text(),
      MANIFEST_TIMEOUT_MS,
      'Reading release manifest timed out. Tap Retry to check again.'
    );
    try {
      return JSON.parse(raw) as unknown;
    } catch {
      throw new ManifestCheckError('malformed_manifest', 'Update manifest format is invalid.');
    }
  }
  try {
    return (await response.json()) as unknown;
  } catch {
    throw new ManifestCheckError('malformed_manifest', 'Update manifest format is invalid.');
  }
}

export async function fetchLatestManifest(options: {
  signal?: AbortSignal;
} = {}): Promise<LatestManifest> {
  if (options.signal?.aborted) {
    throw new RequestAbortedError();
  }

  const net = await NetInfo.fetch();
  if (net.isConnected === false || net.isInternetReachable === false) {
    throw new UpdateCheckOfflineError();
  }

  const manifestUrl = getLatestManifestUrl();
  let lastError: unknown;

  for (let attempt = 0; attempt < MANIFEST_MAX_TRIES; attempt += 1) {
    const startedAt = Date.now();
    try {
      const response = await fetchWithTimeout(manifestUrl, {
        method: 'GET',
        redirect: 'follow',
        headers: { Accept: 'application/json, */*' },
        timeoutMs: MANIFEST_TIMEOUT_MS,
        timeoutMessage: 'GitHub Releases took too long to respond. Tap Retry to check again.',
        signal: options.signal,
      });
      if (!response.ok) {
        throw new ManifestCheckError(
          'http_error',
          `Manifest server returned ${response.status}.`,
          response.status
        );
      }
      const json = await parseManifestPayload(response);
      const parsed = LatestManifestSchema.safeParse(json);
      if (!parsed.success) {
        throw new ManifestCheckError('malformed_manifest', 'Update manifest format is invalid.');
      }
      return parsed.data;
    } catch (error: unknown) {
      if (error instanceof RequestAbortedError) {
        throw error;
      }

      let classified: Error;
      if (error instanceof ManifestCheckError) {
        classified = error;
      } else if (error instanceof TimeoutError) {
        classified = new ManifestCheckError('timeout', error.message);
      } else {
        const rawMsg = error instanceof Error ? error.message : 'Unable to reach GitHub Releases.';
        classified = new ManifestCheckError(
          'network_error',
          `Release manifest check failed (${rawMsg}).`
        );
      }
      lastError = classified;

      if (process.env.NODE_ENV !== 'test') {
        console.warn('[LumenUpdater] APK manifest check attempt failed', {
          attempt: attempt + 1,
          elapsedMs: Date.now() - startedAt,
          kind: classified instanceof ManifestCheckError ? classified.kind : 'unknown',
          status: classified instanceof ManifestCheckError ? classified.status : undefined,
        });
      }

      const isNonRetryable =
        classified instanceof ManifestCheckError &&
        (classified.kind === 'malformed_manifest' ||
          (classified.kind === 'http_error' &&
            typeof classified.status === 'number' &&
            classified.status >= 400 &&
            classified.status < 500 &&
            classified.status !== 429));

      if (isNonRetryable) {
        throw classified;
      }

      if (attempt < MANIFEST_MAX_TRIES - 1) {
        await sleepWithAbort(450 * Math.pow(2, attempt), options.signal);
      }
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new ManifestCheckError('network_error', 'Unable to check GitHub Releases for updates.');
}

export type ExpoOtaCheckStatus =
  | 'disabled'
  | 'up_to_date'
  | 'downloaded'
  | 'offline'
  | 'timeout'
  | 'error';

export interface ExpoOtaSyncResult {
  status: ExpoOtaCheckStatus;
  justUpdated: boolean;
  updateDownloaded: boolean;
  offline: boolean;
  errorMessage?: string;
}

/**
 * Checks whether current launch applied a fresh Expo OTA bundle and checks/downloads
 * any compatible JS-only OTA update without throwing or masking server failures.
 */
export async function checkAndSyncExpoOta(options: {
  signal?: AbortSignal;
} = {}): Promise<ExpoOtaSyncResult> {
  if (options.signal?.aborted) {
    throw new RequestAbortedError();
  }

  if (!Updates.isEnabled) {
    return { status: 'disabled', justUpdated: false, updateDownloaded: false, offline: false };
  }

  let justUpdated = false;
  if (!Updates.isEmbeddedLaunch && Updates.updateId) {
    const previousId = appStorage.getString(LAST_OTA_ID_KEY);
    if (previousId !== Updates.updateId) {
      appStorage.setString(LAST_OTA_ID_KEY, Updates.updateId);
      justUpdated = true;
    }
  }

  const net = await NetInfo.fetch();
  if (net.isConnected === false || net.isInternetReachable === false) {
    return {
      status: 'offline',
      justUpdated,
      updateDownloaded: false,
      offline: true,
      errorMessage: "You're offline. Connect to check Expo OTA updates.",
    };
  }

  try {
    const check = await withTimeout(
      Updates.checkForUpdateAsync(),
      OTA_CHECK_TIMEOUT_MS,
      'Expo OTA update server took too long to respond.'
    );
    if (options.signal?.aborted) {
      throw new RequestAbortedError();
    }
    if (!check.isAvailable) {
      return {
        status: 'up_to_date',
        justUpdated,
        updateDownloaded: false,
        offline: false,
      };
    }

    const fetched = await withTimeout(
      Updates.fetchUpdateAsync(),
      OTA_FETCH_TIMEOUT_MS,
      'Downloading the Expo OTA update timed out.'
    );
    const updateDownloaded = Boolean(fetched.isNew);
    return {
      status: updateDownloaded ? 'downloaded' : 'up_to_date',
      justUpdated,
      updateDownloaded,
      offline: false,
    };
  } catch (error: unknown) {
    if (error instanceof RequestAbortedError) {
      throw error;
    }
    const isTimeout = error instanceof TimeoutError;
    const msg =
      error instanceof Error && error.message
        ? error.message
        : 'Expo OTA update check failed.';
    if (process.env.NODE_ENV !== 'test') {
      console.warn('[LumenUpdater] Expo OTA check failed', {
        kind: isTimeout ? 'timeout' : 'error',
        message: msg,
      });
    }
    return {
      status: isTimeout ? 'timeout' : 'error',
      justUpdated,
      updateDownloaded: false,
      offline: false,
      errorMessage: msg,
    };
  }
}

export async function syncExpoOtaOnLaunch(): Promise<boolean> {
  try {
    const result = await checkAndSyncExpoOta();
    return result.justUpdated;
  } catch {
    return false;
  }
}

export async function reloadAppForOtaUpdate(): Promise<void> {
  if (!Updates.isEnabled) return;
  await Updates.reloadAsync();
}
