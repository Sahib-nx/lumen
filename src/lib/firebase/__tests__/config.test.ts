import { getFirebaseRuntimeConfig } from '../config';

describe('getFirebaseRuntimeConfig', () => {
  it('maps validated EXPO_PUBLIC_* env values into runtime config', () => {
    const config = getFirebaseRuntimeConfig({
      EXPO_PUBLIC_FIREBASE_API_KEY: 'key',
      EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN: 'lumen.firebaseapp.com',
      EXPO_PUBLIC_FIREBASE_PROJECT_ID: 'lumen',
      EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET: 'lumen.firebasestorage.app',
      EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID: '999',
      EXPO_PUBLIC_FIREBASE_APP_ID: '1:999:android:abc',
      EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID: 'web-client-123',
      EXPO_PUBLIC_GEMINI_MODEL: 'gemini-2.5-flash',
      EXPO_PUBLIC_FIREBASE_APP_CHECK_DEBUG_TOKEN: 'debug-123',
      EXPO_PUBLIC_LATEST_MANIFEST_URL: undefined,
      EXPO_PUBLIC_UPDATES_URL: undefined,
    });

    expect(config).toEqual({
      apiKey: 'key',
      authDomain: 'lumen.firebaseapp.com',
      projectId: 'lumen',
      storageBucket: 'lumen.firebasestorage.app',
      messagingSenderId: '999',
      appId: '1:999:android:abc',
      googleWebClientId: 'web-client-123',
      geminiModel: 'gemini-2.5-flash',
      appCheckDebugToken: 'debug-123',
    });
  });
});
