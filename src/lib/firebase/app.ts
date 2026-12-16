import { getAI, GoogleAIBackend, type AI } from '@react-native-firebase/ai';
import { getApp, getApps, type ReactNativeFirebase } from '@react-native-firebase/app';
import {
  initializeAppCheck,
  ReactNativeFirebaseAppCheckProvider,
  type AppCheck,
} from '@react-native-firebase/app-check';
import { getAuth, type Auth } from '@react-native-firebase/auth';
import { getFirestore, type Firestore } from '@react-native-firebase/firestore';

import type { AppEnv } from '../env';
import { getFirebaseRuntimeConfig, type FirebaseRuntimeConfig } from './config';

export interface FirebaseServices {
  app: ReactNativeFirebase.FirebaseApp;
  appCheck: AppCheck;
  auth: Auth;
  firestore: Firestore;
  ai: AI;
  config: FirebaseRuntimeConfig;
}

let cachedServices: FirebaseServices | null = null;

/**
 * Initializes native React Native Firebase services (backed by google-services.json),
 * App Check, Auth, Firestore, and Firebase AI Logic once per app lifecycle.
 */
export function initializeFirebaseServices(env: AppEnv): FirebaseServices {
  if (cachedServices) {
    return cachedServices;
  }

  if (getApps().length === 0) {
    throw new Error(
      'Native Firebase default app is not initialized. Ensure google-services.json is present for prebuild.'
    );
  }

  const app = getApp();
  const runtimeConfig = getFirebaseRuntimeConfig(env);

  const appCheckProvider = new ReactNativeFirebaseAppCheckProvider();
  appCheckProvider.configure({
    android: {
      provider: __DEV__ ? 'debug' : 'playIntegrity',
      debugToken: runtimeConfig.appCheckDebugToken,
    },
  });

  const appCheck = initializeAppCheck(app, {
    provider: appCheckProvider,
    isTokenAutoRefreshEnabled: true,
  });

  const auth = getAuth(app);
  const firestore = getFirestore(app);
  const ai = getAI(app, { backend: new GoogleAIBackend() });

  cachedServices = {
    app,
    appCheck,
    auth,
    firestore,
    ai,
    config: runtimeConfig,
  };

  return cachedServices;
}

/**
 * Returns initialized Firebase services, or null if not yet initialized.
 */
export function getFirebaseServices(): FirebaseServices | null {
  return cachedServices;
}
