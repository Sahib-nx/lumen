import { statusCodes } from '@react-native-google-signin/google-signin';

import { TimeoutError } from '@/lib/utils/network';

const FIREBASE_AUTH_ERROR_MAP: Record<string, string> = {
  'auth/invalid-email': 'That email address does not look quite right. Double-check and try again.',
  'auth/missing-email': 'Please enter your email address first.',
  'auth/user-disabled': 'This account has been disabled. Contact support if this was unexpected.',
  'auth/user-not-found': 'No Lumen account found with that email. Try creating a new account.',
  'auth/wrong-password': 'Incorrect password. Try again or tap Forgot password.',
  'auth/invalid-credential': 'Email or password is incorrect. Please check and try again.',
  'auth/email-already-in-use': 'An account already exists with this email. Sign in instead.',
  'auth/weak-password': 'Choose a stronger password (at least 6 characters).',
  'auth/too-many-requests': 'Too many attempts right now. Please wait a minute and try again.',
  'auth/network-request-failed': 'No internet connection. Connect and try again.',
  'auth/operation-not-allowed': 'This sign-in method is not enabled for this Firebase project.',
  'auth/account-exists-with-different-credential':
    'An account already exists with this email using a different sign-in method.',
  'auth/credential-already-in-use': 'This Google account is already linked to another user.',
  'auth/requires-recent-login': 'Please sign in again to complete this security action.',
  'auth/user-token-expired': 'Your session expired. Please sign in again.',
  'auth/popup-closed-by-user': 'Sign-in was cancelled before finishing.',
  'auth/internal-error': 'Something went wrong on the auth server. Please try again.',
};

export class AuthCancelledError extends Error {
  constructor() {
    super('Sign-in was cancelled.');
    this.name = 'AuthCancelledError';
  }
}

function extractErrorCode(error: unknown): string | undefined {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    return typeof code === 'string' ? code : undefined;
  }
  return undefined;
}

/**
 * Converts any Firebase Auth or Google Sign-In error into a friendly user-facing message.
 */
export function mapAuthError(error: unknown): string {
  if (error instanceof TimeoutError) {
    return error.message;
  }
  if (error instanceof AuthCancelledError) {
    return error.message;
  }

  const code = extractErrorCode(error);
  if (code) {
    if (code === statusCodes.SIGN_IN_CANCELLED) {
      return 'Google sign-in was cancelled.';
    }
    if (code === statusCodes.IN_PROGRESS) {
      return 'Sign-in is already in progress.';
    }
    if (code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) {
      return 'Google Play Services is unavailable or outdated on this device.';
    }
    const mapped = FIREBASE_AUTH_ERROR_MAP[code];
    if (mapped) {
      return mapped;
    }
  }

  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }

  return 'Could not complete sign-in right now. Please try again.';
}
