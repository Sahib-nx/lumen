import NetInfo from '@react-native-community/netinfo';
import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import { z } from 'zod';

import { appStorage } from '@/lib/storage';
import { withTimeout } from '@/lib/utils/network';

const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 10_000;
const FETCH_MAX_TRIES = 3;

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

class NonRetryableHttpError extends Error {
  readonly status: number;

  constructor(status: number) {
    super(`Manifest server returned ${status}.`);
    this.name = 'NonRetryableHttpError';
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

export async function fetchLatestManifest(): Promise<LatestManifest> {
  const net = await NetInfo.fetch();
  if (net.isConnected === false || net.isInternetReachable === false) {
    throw new UpdateCheckOfflineError();
  }

  const manifestUrl = getLatestManifestUrl();
  let lastError: unknown;

  for (let attempt = 0; attempt < FETCH_MAX_TRIES; attempt += 1) {
    try {
      const response = await withTimeout(
        fetch(manifestUrl, { headers: { Accept: 'application/json', 'Cache-Control': 'no-cache' } }),
        FETCH_TIMEOUT_MS
      );
      if (!response.ok) {
        if (response.status >= 400 && response.status < 500 && response.status !== 429) {
          throw new NonRetryableHttpError(response.status);
        }
        throw new Error(`Manifest server returned ${response.status}.`);
      }
      const json: unknown = await response.json();
      const parsed = LatestManifestSchema.safeParse(json);
      if (!parsed.success) {
        throw new Error('Update manifest format is invalid.');
      }
      return parsed.data;
    } catch (error: unknown) {
      lastError = error;
      if (error instanceof NonRetryableHttpError) {
        throw error;
      }
      if (attempt < FETCH_MAX_TRIES - 1) {
        await new Promise((resolve) => setTimeout(resolve, 450 * Math.pow(2, attempt)));
      }
    }
  }

  throw lastError instanceof Error ? lastError : new Error('Unable to check for updates.');
}

export interface ExpoOtaSyncResult {
  justUpdated: boolean;
  updateDownloaded: boolean;
  offline: boolean;
}

/**
 * Checks whether current launch applied a fresh Expo OTA bundle and schedules
 * any pending JS-only OTA download quietly for the next restart.
 */
export async function checkAndSyncExpoOta(): Promise<ExpoOtaSyncResult> {
  if (!Updates.isEnabled) {
    return { justUpdated: false, updateDownloaded: false, offline: false };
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
    return { justUpdated, updateDownloaded: false, offline: true };
  }

  let updateDownloaded = false;
  try {
    const check = await withTimeout(Updates.checkForUpdateAsync(), FETCH_TIMEOUT_MS);
    if (check.isAvailable) {
      const fetched = await withTimeout(Updates.fetchUpdateAsync(), FETCH_TIMEOUT_MS * 2);
      updateDownloaded = Boolean(fetched.isNew);
    }
  } catch {
    // Non-blocking: OTA check failures never block startup
  }

  return { justUpdated, updateDownloaded, offline: false };
}

export async function syncExpoOtaOnLaunch(): Promise<boolean> {
  const result = await checkAndSyncExpoOta();
  return result.justUpdated;
}

export async function reloadAppForOtaUpdate(): Promise<void> {
  if (!Updates.isEnabled) return;
  await Updates.reloadAsync();
}
