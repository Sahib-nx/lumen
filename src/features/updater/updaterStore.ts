import { RequestAbortedError } from '@/lib/utils/network';
import { create } from 'zustand';

import {
  cleanupApkIfInstalled,
  downloadApkWithProgress,
  launchApkInstaller,
} from './apkInstaller';
import {
  checkAndSyncExpoOta,
  compareManifestWithInstalled,
  fetchLatestManifest,
  getInstalledVersionInfo,
  markUpdateCheckRun,
  shouldRunScheduledUpdateCheck,
  UpdateCheckOfflineError,
  type ExpoOtaCheckStatus,
  type ExpoOtaSyncResult,
  type LatestManifest,
  type UpdateCheckStatus,
} from './updateManifest';

export type DownloadPhase = 'idle' | 'downloading' | 'ready' | 'permission_needed' | 'error';

export type UpdaterCheckOutcome =
  | 'idle'
  | 'checking'
  | 'up_to_date'
  | 'ota_downloaded'
  | 'apk_available'
  | 'offline'
  | 'failed';

interface UpdaterStoreState {
  checking: boolean;
  status: UpdateCheckStatus;
  checkOutcome: UpdaterCheckOutcome;
  manifest: LatestManifest | null;
  phase: DownloadPhase;
  progress: number;
  errorMessage: string | null;
  apkErrorMessage: string | null;
  otaStatus: ExpoOtaCheckStatus | 'idle';
  otaErrorMessage: string | null;
  apkDownloadErrorMessage: string | null;
  offlineNotice: string | null;
  otaReadyToReload: boolean;
  dismissedOptional: boolean;
  lastCheckedAtMs: number | null;
  checkForUpdates: (options?: { force?: boolean }) => Promise<UpdateCheckStatus>;
  cancelUpdateCheck: () => void;
  downloadAndInstall: () => Promise<void>;
  dismissOptional: () => void;
}

let activeCheckPromise: Promise<UpdateCheckStatus> | null = null;
let activeCheckController: AbortController | null = null;

function combineMechanismErrors(
  apkError: string | null,
  otaError: string | null
): string | null {
  if (apkError && otaError) {
    return `Release check failed (${apkError}) and Expo OTA check failed (${otaError})`;
  }
  if (apkError) {
    return `Release check failed: ${apkError}`;
  }
  if (otaError) {
    return `Expo OTA check failed: ${otaError}`;
  }
  return null;
}

export const useUpdaterStore = create<UpdaterStoreState>((set, get) => ({
  checking: false,
  status: 'up_to_date',
  checkOutcome: 'idle',
  manifest: null,
  phase: 'idle',
  progress: 0,
  errorMessage: null,
  apkErrorMessage: null,
  otaStatus: 'idle',
  otaErrorMessage: null,
  apkDownloadErrorMessage: null,
  offlineNotice: null,
  otaReadyToReload: false,
  dismissedOptional: false,
  lastCheckedAtMs: null,

  cancelUpdateCheck: () => {
    if (activeCheckController) {
      activeCheckController.abort();
      activeCheckController = null;
    }
    activeCheckPromise = null;
    if (get().checking) {
      set({ checking: false, checkOutcome: 'idle' });
    }
  },

  checkForUpdates: async (options = {}) => {
    const installed = getInstalledVersionInfo();
    cleanupApkIfInstalled(installed.versionCode);

    if (!options.force && !shouldRunScheduledUpdateCheck()) {
      return get().status;
    }
    if (activeCheckPromise) {
      return activeCheckPromise;
    }

    const controller = new AbortController();
    activeCheckController = controller;

    activeCheckPromise = (async () => {
      set({
        checking: true,
        checkOutcome: 'checking',
        errorMessage: null,
        apkErrorMessage: null,
        otaErrorMessage: null,
        offlineNotice: null,
      });

      try {
        const [manifestOutcome, otaOutcome] = await Promise.allSettled([
          fetchLatestManifest({ signal: controller.signal }),
          options.force
            ? checkAndSyncExpoOta({ signal: controller.signal })
            : Promise.resolve<ExpoOtaSyncResult>({
                status: 'disabled',
                justUpdated: false,
                updateDownloaded: false,
                offline: false,
              }),
        ]);

        if (controller.signal.aborted) {
          set({ checking: false });
          return get().status;
        }

        let nextStatus = get().status;
        let nextManifest = get().manifest;
        let apkError: string | null = null;
        let apkOffline = false;

        if (manifestOutcome.status === 'fulfilled') {
          nextManifest = manifestOutcome.value;
          nextStatus = compareManifestWithInstalled(installed.versionCode, nextManifest);
        } else if (manifestOutcome.reason instanceof RequestAbortedError) {
          set({ checking: false });
          return get().status;
        } else if (manifestOutcome.reason instanceof UpdateCheckOfflineError) {
          apkOffline = true;
        } else {
          apkError =
            manifestOutcome.reason instanceof Error
              ? manifestOutcome.reason.message
              : 'Unable to reach GitHub release manifest.';
        }

        let otaStatus: ExpoOtaCheckStatus | 'idle' = get().otaStatus;
        let otaError: string | null = null;
        let otaOffline = false;
        let otaDownloaded = false;

        if (otaOutcome.status === 'fulfilled') {
          const ota = otaOutcome.value;
          otaStatus = ota.status;
          otaDownloaded = ota.updateDownloaded;
          if (ota.status === 'offline') {
            otaOffline = true;
          } else if (ota.status === 'timeout' || ota.status === 'error') {
            otaError = ota.errorMessage ?? 'Expo OTA service did not respond.';
          }
        } else if (otaOutcome.reason instanceof RequestAbortedError) {
          set({ checking: false });
          return get().status;
        } else {
          otaStatus = 'error';
          otaError =
            otaOutcome.reason instanceof Error
              ? otaOutcome.reason.message
              : 'Expo OTA update check failed.';
        }

        const combinedError = combineMechanismErrors(apkError, otaError);
        const bothOffline =
          apkOffline && (otaOffline || !options.force || otaStatus === 'disabled');
        const nextOfflineNotice =
          bothOffline || (apkOffline && !combinedError)
            ? "You're offline. Connect to the internet to check for updates."
            : null;

        if (!apkError && !apkOffline && !otaError) {
          markUpdateCheckRun();
        }

        let checkOutcome: UpdaterCheckOutcome = 'up_to_date';
        if (nextOfflineNotice) {
          checkOutcome = 'offline';
        } else if (combinedError) {
          checkOutcome = 'failed';
        } else if (nextStatus === 'optional_update' || nextStatus === 'forced_update') {
          checkOutcome = 'apk_available';
        } else if (get().otaReadyToReload || otaDownloaded) {
          checkOutcome = 'ota_downloaded';
        }

        set({
          checking: false,
          checkOutcome,
          manifest: nextManifest,
          status: nextStatus,
          errorMessage: options.force ? combinedError : null,
          apkErrorMessage: options.force ? apkError : null,
          otaStatus,
          otaErrorMessage: options.force ? otaError : null,
          offlineNotice: options.force ? nextOfflineNotice : null,
          otaReadyToReload: get().otaReadyToReload || otaDownloaded,
          dismissedOptional:
            options.force && !apkError ? false : get().dismissedOptional,
          lastCheckedAtMs: Date.now(),
        });

        return nextStatus;
      } finally {
        if (activeCheckController === controller) {
          activeCheckController = null;
        }
        activeCheckPromise = null;
      }
    })();

    return activeCheckPromise;
  },

  downloadAndInstall: async () => {
    const manifest = get().manifest;
    if (!manifest) return;

    set({
      phase: 'downloading',
      progress: 0,
      errorMessage: null,
      apkDownloadErrorMessage: null,
    });
    try {
      await downloadApkWithProgress({
        apkUrl: manifest.apkUrl,
        targetVersionCode: manifest.versionCode,
        onProgress: (ratio) => set({ progress: ratio }),
      });

      set({ phase: 'ready', progress: 1 });
      try {
        await launchApkInstaller();
      } catch (installErr: unknown) {
        const msg = installErr instanceof Error ? installErr.message : String(installErr);
        const permissionIssue = /permission|unknown|security|install/i.test(msg);
        set({
          phase: permissionIssue ? 'permission_needed' : 'error',
          apkDownloadErrorMessage: permissionIssue
            ? 'Allow "Install unknown apps" for Lumen in Android Settings, then tap Retry Installer.'
            : msg,
          errorMessage: permissionIssue
            ? 'Allow "Install unknown apps" for Lumen in Android Settings, then tap Retry Installer.'
            : msg,
        });
      }
    } catch (downloadErr: unknown) {
      const msg =
        downloadErr instanceof Error
          ? downloadErr.message
          : 'APK download failed. Please retry.';
      set({
        phase: 'error',
        apkDownloadErrorMessage: msg,
        errorMessage: msg,
      });
    }
  },

  dismissOptional: () => {
    if (get().status === 'optional_update') {
      set({ dismissedOptional: true });
    }
  },
}));
