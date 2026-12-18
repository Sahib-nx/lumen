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
  type LatestManifest,
  type UpdateCheckStatus,
} from './updateManifest';

export type DownloadPhase = 'idle' | 'downloading' | 'ready' | 'permission_needed' | 'error';

interface UpdaterStoreState {
  checking: boolean;
  status: UpdateCheckStatus;
  manifest: LatestManifest | null;
  phase: DownloadPhase;
  progress: number;
  errorMessage: string | null;
  offlineNotice: string | null;
  otaReadyToReload: boolean;
  dismissedOptional: boolean;
  checkForUpdates: (options?: { force?: boolean }) => Promise<UpdateCheckStatus>;
  downloadAndInstall: () => Promise<void>;
  dismissOptional: () => void;
}

let activeCheckPromise: Promise<UpdateCheckStatus> | null = null;

export const useUpdaterStore = create<UpdaterStoreState>((set, get) => ({
  checking: false,
  status: 'up_to_date',
  manifest: null,
  phase: 'idle',
  progress: 0,
  errorMessage: null,
  offlineNotice: null,
  otaReadyToReload: false,
  dismissedOptional: false,

  checkForUpdates: async (options = {}) => {
    const installed = getInstalledVersionInfo();
    cleanupApkIfInstalled(installed.versionCode);

    if (!options.force && !shouldRunScheduledUpdateCheck()) {
      return get().status;
    }
    if (activeCheckPromise) {
      return activeCheckPromise;
    }

    activeCheckPromise = (async () => {
      set({ checking: true, errorMessage: null, offlineNotice: null });
      try {
        const [manifest, otaResult] = await Promise.all([
          fetchLatestManifest(),
          options.force
            ? checkAndSyncExpoOta()
            : Promise.resolve({ justUpdated: false, updateDownloaded: false, offline: false }),
        ]);
        markUpdateCheckRun();
        const status = compareManifestWithInstalled(installed.versionCode, manifest);
        set({
          checking: false,
          manifest,
          status,
          offlineNotice: null,
          otaReadyToReload: get().otaReadyToReload || otaResult.updateDownloaded,
          dismissedOptional: options.force ? false : get().dismissedOptional,
        });
        return status;
      } catch (error: unknown) {
        if (error instanceof UpdateCheckOfflineError) {
          set({
            checking: false,
            errorMessage: null,
            offlineNotice: options.force ? error.message : null,
          });
          return get().status;
        }
        const msg = error instanceof Error ? error.message : 'Unable to check updates.';
        set({ checking: false, errorMessage: options.force ? msg : null, offlineNotice: null });
        return get().status;
      } finally {
        activeCheckPromise = null;
      }
    })();

    return activeCheckPromise;
  },

  downloadAndInstall: async () => {
    const manifest = get().manifest;
    if (!manifest) return;

    set({ phase: 'downloading', progress: 0, errorMessage: null });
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
        const permissionIssue =
          /permission|unknown|security|install/i.test(msg);
        set({
          phase: permissionIssue ? 'permission_needed' : 'error',
          errorMessage: permissionIssue
            ? 'Allow "Install unknown apps" for Lumen in Android Settings, then tap Install.'
            : msg,
        });
      }
    } catch (downloadErr: unknown) {
      set({
        phase: 'error',
        errorMessage:
          downloadErr instanceof Error ? downloadErr.message : 'APK download failed.',
      });
    }
  },

  dismissOptional: () => {
    if (get().status === 'optional_update') {
      set({ dismissedOptional: true });
    }
  },
}));
