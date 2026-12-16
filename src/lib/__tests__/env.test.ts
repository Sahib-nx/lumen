import { parseEnv } from '../env';

const VALID_ENV = {
  EXPO_PUBLIC_FIREBASE_API_KEY: 'AIzaSyTestKey123',
  EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN: 'lumen-test.firebaseapp.com',
  EXPO_PUBLIC_FIREBASE_PROJECT_ID: 'lumen-test',
  EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET: 'lumen-test.firebasestorage.app',
  EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID: '123456789012',
  EXPO_PUBLIC_FIREBASE_APP_ID: '1:123456789012:android:abcdef123456',
};

describe('parseEnv', () => {
  it('returns validated data with default Gemini model when required variables are present', () => {
    const result = parseEnv(VALID_ENV);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.EXPO_PUBLIC_FIREBASE_PROJECT_ID).toBe('lumen-test');
      expect(result.data.EXPO_PUBLIC_GEMINI_MODEL).toBe('gemini-3.5-flash-lite');
      expect(result.data.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID).toBeUndefined();
      expect(result.data.EXPO_PUBLIC_FIREBASE_APP_CHECK_DEBUG_TOKEN).toBeUndefined();
    }
  });

  it('trims whitespace and preserves optional env variables when provided', () => {
    const result = parseEnv({
      ...VALID_ENV,
      EXPO_PUBLIC_FIREBASE_PROJECT_ID: '  lumen-test  ',
      EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID: '  client-id.apps.googleusercontent.com  ',
      EXPO_PUBLIC_GEMINI_MODEL: '  gemini-2.5-pro  ',
      EXPO_PUBLIC_FIREBASE_APP_CHECK_DEBUG_TOKEN: '  debug-token-123  ',
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.EXPO_PUBLIC_FIREBASE_PROJECT_ID).toBe('lumen-test');
      expect(result.data.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID).toBe(
        'client-id.apps.googleusercontent.com'
      );
      expect(result.data.EXPO_PUBLIC_GEMINI_MODEL).toBe('gemini-2.5-pro');
      expect(result.data.EXPO_PUBLIC_FIREBASE_APP_CHECK_DEBUG_TOKEN).toBe('debug-token-123');
    }
  });

  it('reports every missing or empty required variable cleanly without throwing', () => {
    const result = parseEnv({
      EXPO_PUBLIC_FIREBASE_API_KEY: '',
      EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN: undefined,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      const keys = result.issues.map((issue) => issue.key);
      expect(keys).toContain('EXPO_PUBLIC_FIREBASE_API_KEY');
      expect(keys).toContain('EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN');
      expect(keys).toContain('EXPO_PUBLIC_FIREBASE_PROJECT_ID');
      expect(keys).toContain('EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET');
      expect(keys).toContain('EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID');
      expect(keys).toContain('EXPO_PUBLIC_FIREBASE_APP_ID');
    }
  });
});
