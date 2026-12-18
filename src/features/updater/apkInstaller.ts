import NetInfo from '@react-native-community/netinfo';
import { File, Paths } from 'expo-file-system';
import * as IntentLauncher from 'expo-intent-launcher';

import { appStorage } from '@/lib/storage';

const APK_FILENAME = 'lumen-update.apk';
const PENDING_APK_VERSION_KEY = 'lumen.updater.pending_apk_version_code.v1';
const MIN_VALID_APK_BYTES = 1_000_000;
const APK_IDLE_TIMEOUT_MS = 45_000;
const FLAG_GRANT_READ_URI_PERMISSION = 1;
const FLAG_ACTIVITY_NEW_TASK = 268435456;

export type ApkDownloadErrorKind =
  | 'invalid_url'
  | 'offline'
  | 'timeout'
  | 'size_mismatch'
  | 'interrupted';

export class ApkDownloadError extends Error {
  readonly kind: ApkDownloadErrorKind;

  constructor(kind: ApkDownloadErrorKind, message: string) {
    super(message);
    this.name = 'ApkDownloadError';
    this.kind = kind;
  }
}

function getTargetApkFile(): File {
  return new File(Paths.cache, APK_FILENAME);
}

/**
 * Deletes cached update APK once installed versionCode matches or exceeds downloaded versionCode.
 */
export function cleanupApkIfInstalled(installedVersionCode: number): void {
  const raw = appStorage.getString(PENDING_APK_VERSION_KEY);
  if (!raw) return;
  const pendingCode = Number(raw);
  if (!Number.isFinite(pendingCode) || installedVersionCode >= pendingCode) {
    try {
      const file = getTargetApkFile();
      if (file.exists) {
        file.delete();
      }
    } catch {
      // Ignore cleanup issues
    }
    appStorage.remove(PENDING_APK_VERSION_KEY);
  }
}

export async function downloadApkWithProgress(params: {
  apkUrl: string;
  targetVersionCode: number;
  onProgress: (ratio: number) => void;
}): Promise<File> {
  if (!params.apkUrl.startsWith('https://')) {
    throw new ApkDownloadError('invalid_url', 'APK download URL must use HTTPS.');
  }

  const net = await NetInfo.fetch();
  if (net.isConnected === false || net.isInternetReachable === false) {
    throw new ApkDownloadError(
      'offline',
      "You're offline. Reconnect to download the APK update."
    );
  }

  const destination = getTargetApkFile();
  if (destination.exists) {
    destination.delete();
  }
  let expectedBytes = 0;
  let lastProgressAt = Date.now();
  let stallTimer: ReturnType<typeof setInterval> | undefined;

  const task = File.createDownloadTask(params.apkUrl, destination, {
    onProgress: ({ bytesWritten, totalBytes }) => {
      lastProgressAt = Date.now();
      if (totalBytes > 0) {
        expectedBytes = totalBytes;
        params.onProgress(Math.max(0, Math.min(1, bytesWritten / totalBytes)));
      }
    },
  });

  const stallPromise = new Promise<never>((_, reject) => {
    stallTimer = setInterval(() => {
      if (Date.now() - lastProgressAt >= APK_IDLE_TIMEOUT_MS) {
        void Promise.resolve(
          (task as { cancelAsync?: () => Promise<void> }).cancelAsync?.()
        ).catch(() => {});
        reject(
          new ApkDownloadError(
            'timeout',
            'APK download stalled before completing. Tap Update now to retry.'
          )
        );
      }
    }, 1000);
  });

  let downloaded: File | null;
  try {
    downloaded = await Promise.race([task.downloadAsync(), stallPromise]);
  } catch (error: unknown) {
    if (error instanceof ApkDownloadError) {
      throw error;
    }
    const msg = error instanceof Error ? error.message : 'APK download failed.';
    throw new ApkDownloadError('interrupted', `APK download failed (${msg}).`);
  } finally {
    if (stallTimer) {
      clearInterval(stallTimer);
    }
  }

  if (!downloaded) {
    throw new ApkDownloadError('interrupted', 'APK download was interrupted. Please retry.');
  }

  const actualSize = downloaded.size;
  if (actualSize < MIN_VALID_APK_BYTES || (expectedBytes > 0 && actualSize < expectedBytes)) {
    try {
      if (downloaded.exists) {
        downloaded.delete();
      }
    } catch {
      // Ignore cleanup failure
    }
    throw new ApkDownloadError(
      'size_mismatch',
      'Downloaded APK was incomplete or corrupted. Please retry.'
    );
  }

  appStorage.setString(PENDING_APK_VERSION_KEY, String(params.targetVersionCode));
  return downloaded;
}

export async function launchApkInstaller(): Promise<void> {
  const file = getTargetApkFile();
  if (!file.exists) {
    throw new Error('Update APK file was not found. Please download again.');
  }

  const contentUri = file.contentUri;
  await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
    data: contentUri,
    type: 'application/vnd.android.package-archive',
    flags: FLAG_GRANT_READ_URI_PERMISSION | FLAG_ACTIVITY_NEW_TASK,
  });
}

export async function openUnknownSourcesPermissionSettings(): Promise<void> {
  try {
    await IntentLauncher.startActivityAsync('android.settings.MANAGE_UNKNOWN_APP_SOURCES', {
      data: 'package:com.sahib.lumen',
      flags: FLAG_ACTIVITY_NEW_TASK,
    });
  } catch {
    await IntentLauncher.startActivityAsync(IntentLauncher.ActivityAction.SECURITY_SETTINGS);
  }
}
