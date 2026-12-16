import { getAI, GoogleAIBackend, type AI } from '@react-native-firebase/ai';
import { getApp, getApps, type ReactNativeFirebase } from '@react-native-firebase/app';
import {
  getToken,
  initializeAppCheck,
  ReactNativeFirebaseAppCheckProvider,
  type AppCheck,
} from '@react-native-firebase/app-check';
import { getAuth, type Auth } from '@react-native-firebase/auth';
import {
  initializeFirestore,
  type Firestore,
} from '@react-native-firebase/firestore';

import type { AppEnv } from '../env';
import { getFirebaseRuntimeConfig, type FirebaseRuntimeConfig } from './config';

const FIRESTORE_CACHE_BYTES = 50 * 1024 * 1024; // 50 MB sensible offline cache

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
 * App Check, Auth, Firestore (with explicit 50 MB offline persistence), and Firebase AI Logic.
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

  if (__DEV__) {
    void getToken(appCheck, false)
      .then((result) => {
        console.info('[Lumen AppCheck] Debug token:', result.token);
      })
      .catch((error: unknown) => {
        console.warn('[Lumen AppCheck] Unable to read debug token:', error);
      });
  }

  const auth = getAuth(app);
  const firestore = initializeFirestore(app, {
    persistence: true,
    cacheSizeBytes: FIRESTORE_CACHE_BYTES,
  });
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

export function getFirebaseServices(): FirebaseServices | null {
  return cachedServices;
}

export function requireFirebaseServices(): FirebaseServices {
  if (!cachedServices) {
    throw new Error('Firebase services are not initialized yet.');
  }
  return cachedServices;
}
