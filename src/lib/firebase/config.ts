import type { AppEnv } from '../env';

export interface FirebaseRuntimeConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  googleWebClientId?: string;
  geminiModel: string;
  appCheckDebugToken?: string;
}

/**
 * Extracts validated Firebase configuration fields from environment variables.
 */
export function getFirebaseRuntimeConfig(env: AppEnv): FirebaseRuntimeConfig {
  return {
    apiKey: env.EXPO_PUBLIC_FIREBASE_API_KEY,
    authDomain: env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN,
    projectId: env.EXPO_PUBLIC_FIREBASE_PROJECT_ID,
    storageBucket: env.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
    appId: env.EXPO_PUBLIC_FIREBASE_APP_ID,
    googleWebClientId: env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID,
    geminiModel: env.EXPO_PUBLIC_GEMINI_MODEL,
    appCheckDebugToken: env.EXPO_PUBLIC_FIREBASE_APP_CHECK_DEBUG_TOKEN,
  };
}
