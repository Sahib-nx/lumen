import { File, Paths } from 'expo-file-system';
import * as IntentLauncher from 'expo-intent-launcher';

import { appStorage } from '@/lib/storage';

const APK_FILENAME = 'lumen-update.apk';
const PENDING_APK_VERSION_KEY = 'lumen.updater.pending_apk_version_code.v1';
const MIN_VALID_APK_BYTES = 1_000_000;
const FLAG_GRANT_READ_URI_PERMISSION = 1;
const FLAG_ACTIVITY_NEW_TASK = 268435456;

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
    throw new Error('APK download URL must use HTTPS.');
  }

  const destination = getTargetApkFile();
  if (destination.exists) {
    destination.delete();
  }
  let expectedBytes = 0;

  const task = File.createDownloadTask(params.apkUrl, destination, {
    onProgress: ({ bytesWritten, totalBytes }) => {
      if (totalBytes > 0) {
        expectedBytes = totalBytes;
        params.onProgress(Math.max(0, Math.min(1, bytesWritten / totalBytes)));
      }
    },
  });

  const downloaded = await task.downloadAsync();
  if (!downloaded) {
    throw new Error('Download was paused or interrupted.');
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
    throw new Error('Downloaded APK size check failed. Please retry.');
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
