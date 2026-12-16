import { onAuthStateChanged, type User } from '@react-native-firebase/auth';
import { create } from 'zustand';

import { ensureUserSeeded, getFirebaseServices } from '@/lib/firebase';
import { appStorage } from '@/lib/storage';

const ONBOARDING_KEY_PREFIX = 'lumen.onboarding.done.';

export interface AuthUserSummary {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
}

interface AuthStoreState {
  user: AuthUserSummary | null;
  initialized: boolean;
  onboardingDone: boolean;
  setFromFirebaseUser: (fbUser: User | null) => void;
  setOnboardingDone: (uid: string, done: boolean) => void;
}

export function getCachedOnboardingDone(uid: string): boolean {
  return appStorage.getBoolean(`${ONBOARDING_KEY_PREFIX}${uid}`) === true;
}

export function setCachedOnboardingDone(uid: string, done: boolean): void {
  appStorage.setBoolean(`${ONBOARDING_KEY_PREFIX}${uid}`, done);
}

function toAuthSummary(fbUser: User): AuthUserSummary {
  return {
    uid: fbUser.uid,
    email: fbUser.email,
    displayName: fbUser.displayName,
    photoURL: fbUser.photoURL,
  };
}

export const useAuthStore = create<AuthStoreState>((set) => ({
  user: null,
  initialized: false,
  onboardingDone: false,
  setFromFirebaseUser: (fbUser) => {
    if (!fbUser) {
      set({ user: null, initialized: true, onboardingDone: false });
      return;
    }
    set({
      user: toAuthSummary(fbUser),
      initialized: true,
      onboardingDone: getCachedOnboardingDone(fbUser.uid),
    });
  },
  setOnboardingDone: (uid, done) => {
    setCachedOnboardingDone(uid, done);
    set((state) => (state.user?.uid === uid ? { onboardingDone: done } : state));
  },
}));

/**
 * Starts the native Firebase Auth state listener once and restores session from native cache.
 */
export function startAuthListener(): () => void {
  const services = getFirebaseServices();
  if (!services) {
    useAuthStore.setState({ user: null, initialized: true, onboardingDone: false });
    return () => undefined;
  }

  return onAuthStateChanged(services.auth, (fbUser) => {
    useAuthStore.getState().setFromFirebaseUser(fbUser);
    if (fbUser) {
      const fallbackName = fbUser.displayName ?? fbUser.email?.split('@')[0] ?? 'Friend';
      void ensureUserSeeded(services.firestore, fbUser.uid, fallbackName);
    }
  });
}
