import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  sendPasswordResetEmail,
  signInWithCredential,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
} from '@react-native-firebase/auth';
import {
  GoogleSignin,
  isCancelledResponse,
  isErrorWithCode,
  isSuccessResponse,
  statusCodes,
} from '@react-native-google-signin/google-signin';

import { ensureUserSeeded, requireFirebaseServices } from '@/lib/firebase';
import { withTimeout } from '@/lib/utils/network';
import { AuthCancelledError, mapAuthError } from './authErrors';

let googleConfiguredForClientId: string | null = null;

function ensureGoogleConfigured(webClientId?: string): string {
  if (!webClientId || webClientId.trim().length === 0) {
    throw new Error(
      'Google Sign-In is not configured. Set EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID in .env.'
    );
  }
  if (googleConfiguredForClientId !== webClientId) {
    GoogleSignin.configure({ webClientId });
    googleConfiguredForClientId = webClientId;
  }
  return webClientId;
}

export async function signInWithEmail(email: string, password: string): Promise<void> {
  const { auth } = requireFirebaseServices();
  try {
    await withTimeout(signInWithEmailAndPassword(auth, email.trim(), password), 15000);
  } catch (error: unknown) {
    throw new Error(mapAuthError(error));
  }
}

export async function signUpWithEmail(
  name: string,
  email: string,
  password: string
): Promise<void> {
  const { auth, firestore } = requireFirebaseServices();
  const trimmedName = name.trim();
  try {
    const credential = await withTimeout(
      createUserWithEmailAndPassword(auth, email.trim(), password),
      15000
    );
    if (trimmedName.length > 0) {
      await updateProfile(credential.user, { displayName: trimmedName });
    }
    await ensureUserSeeded(firestore, credential.user.uid, trimmedName || 'Friend');
  } catch (error: unknown) {
    throw new Error(mapAuthError(error));
  }
}

export async function sendPasswordReset(email: string): Promise<void> {
  const { auth } = requireFirebaseServices();
  try {
    await withTimeout(sendPasswordResetEmail(auth, email.trim()), 15000);
  } catch (error: unknown) {
    throw new Error(mapAuthError(error));
  }
}

export async function signInWithGoogle(): Promise<void> {
  const { auth, firestore, config } = requireFirebaseServices();
  try {
    ensureGoogleConfigured(config.googleWebClientId);
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });

    const response = await GoogleSignin.signIn();
    if (isCancelledResponse(response)) {
      throw new AuthCancelledError();
    }
    if (!isSuccessResponse(response) || !response.data.idToken) {
      throw new Error('Google did not return an ID token. Please try again.');
    }

    const googleCredential = GoogleAuthProvider.credential(response.data.idToken);
    const userCredential = await withTimeout(signInWithCredential(auth, googleCredential), 15000);
    const name =
      userCredential.user.displayName ??
      response.data.user.name ??
      userCredential.user.email?.split('@')[0] ??
      'Friend';
    await ensureUserSeeded(firestore, userCredential.user.uid, name);
  } catch (error: unknown) {
    if (
      error instanceof AuthCancelledError ||
      (isErrorWithCode(error) && error.code === statusCodes.SIGN_IN_CANCELLED)
    ) {
      throw new AuthCancelledError();
    }
    throw new Error(mapAuthError(error));
  }
}

export async function signOutUser(): Promise<void> {
  const { auth } = requireFirebaseServices();
  try {
    await signOut(auth);
    if (googleConfiguredForClientId) {
      await GoogleSignin.signOut().catch(() => undefined);
    }
  } catch (error: unknown) {
    throw new Error(mapAuthError(error));
  }
}
