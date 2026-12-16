import * as LocalAuthentication from 'expo-local-authentication';
import { create } from 'zustand';

import { appStorage } from '@/lib/storage';

const APP_LOCK_STORAGE_KEY = 'lumen.security.app_lock_enabled.v1';

function readAppLockPreference(): boolean {
  return appStorage.getBoolean(APP_LOCK_STORAGE_KEY) ?? false;
}

export interface BiometricAvailability {
  hasHardware: boolean;
  isEnrolled: boolean;
}

export async function checkBiometricAvailability(): Promise<BiometricAvailability> {
  try {
    const [hasHardware, isEnrolled] = await Promise.all([
      LocalAuthentication.hasHardwareAsync(),
      LocalAuthentication.isEnrolledAsync(),
    ]);
    return { hasHardware, isEnrolled };
  } catch {
    return { hasHardware: false, isEnrolled: false };
  }
}

export async function promptDeviceUnlock(promptMessage = 'Unlock Lumen'): Promise<boolean> {
  try {
    const result = await LocalAuthentication.authenticateAsync({
      promptMessage,
      fallbackLabel: 'Use device PIN',
      cancelLabel: 'Cancel',
      disableDeviceFallback: false,
    });
    return result.success;
  } catch {
    return false;
  }
}

interface AppLockStoreState {
  enabled: boolean;
  locked: boolean;
  setEnabled: (enabled: boolean) => void;
  setLocked: (locked: boolean) => void;
}

const initialEnabled = readAppLockPreference();

export const useAppLockStore = create<AppLockStoreState>((set) => ({
  enabled: initialEnabled,
  locked: initialEnabled,
  setEnabled: (enabled) => {
    appStorage.setBoolean(APP_LOCK_STORAGE_KEY, enabled);
    set({ enabled, locked: false });
  },
  setLocked: (locked) => set({ locked }),
}));
