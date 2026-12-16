import { z } from 'zod';

const nonEmptyEnvVar = (name: string) =>
  z
    .string({ error: `${name} is required` })
    .trim()
    .min(1, `${name} cannot be empty`);

const optionalTrimmedEnvVar = () =>
  z
    .string()
    .trim()
    .optional()
    .transform((value) => (value && value.length > 0 ? value : undefined));

export const envSchema = z.object({
  EXPO_PUBLIC_FIREBASE_API_KEY: nonEmptyEnvVar('EXPO_PUBLIC_FIREBASE_API_KEY'),
  EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN: nonEmptyEnvVar('EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN'),
  EXPO_PUBLIC_FIREBASE_PROJECT_ID: nonEmptyEnvVar('EXPO_PUBLIC_FIREBASE_PROJECT_ID'),
  EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET: nonEmptyEnvVar('EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET'),
  EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID: nonEmptyEnvVar(
    'EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID'
  ),
  EXPO_PUBLIC_FIREBASE_APP_ID: nonEmptyEnvVar('EXPO_PUBLIC_FIREBASE_APP_ID'),
  EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID: optionalTrimmedEnvVar(),
  EXPO_PUBLIC_GEMINI_MODEL: z
    .string()
    .trim()
    .optional()
    .transform((value) => (value && value.length > 0 ? value : 'gemini-3.5-flash-lite')),
  EXPO_PUBLIC_FIREBASE_APP_CHECK_DEBUG_TOKEN: optionalTrimmedEnvVar(),
  EXPO_PUBLIC_LATEST_MANIFEST_URL: optionalTrimmedEnvVar(),
  EXPO_PUBLIC_UPDATES_URL: optionalTrimmedEnvVar(),
});

export type AppEnv = z.infer<typeof envSchema>;

export interface EnvValidationIssue {
  key: string;
  message: string;
}

export type EnvValidationResult =
  | { ok: true; data: AppEnv }
  | { ok: false; issues: EnvValidationIssue[] };

export type RawEnvInput = Record<string, string | undefined>;

/**
 * Reads EXPO_PUBLIC_* variables using static property access so Expo's
 * Metro bundler can inline them at build time.
 */
export function readRawEnv(): RawEnvInput {
  return {
    EXPO_PUBLIC_FIREBASE_API_KEY: process.env.EXPO_PUBLIC_FIREBASE_API_KEY,
    EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN: process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN,
    EXPO_PUBLIC_FIREBASE_PROJECT_ID: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID,
    EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET: process.env.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET,
    EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID:
      process.env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
    EXPO_PUBLIC_FIREBASE_APP_ID: process.env.EXPO_PUBLIC_FIREBASE_APP_ID,
    EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID,
    EXPO_PUBLIC_GEMINI_MODEL: process.env.EXPO_PUBLIC_GEMINI_MODEL,
    EXPO_PUBLIC_FIREBASE_APP_CHECK_DEBUG_TOKEN:
      process.env.EXPO_PUBLIC_FIREBASE_APP_CHECK_DEBUG_TOKEN,
    EXPO_PUBLIC_LATEST_MANIFEST_URL: process.env.EXPO_PUBLIC_LATEST_MANIFEST_URL,
    EXPO_PUBLIC_UPDATES_URL: process.env.EXPO_PUBLIC_UPDATES_URL,
  };
}

/**
 * Validates raw environment variables against the Zod schema without throwing.
 */
export function parseEnv(rawEnv: RawEnvInput): EnvValidationResult {
  const parsed = envSchema.safeParse(rawEnv);
  if (parsed.success) {
    return { ok: true, data: parsed.data };
  }

  const issues: EnvValidationIssue[] = parsed.error.issues.map((issue) => ({
    key: String(issue.path[0] ?? 'ENV'),
    message: issue.message,
  }));

  return { ok: false, issues };
}

/**
 * Returns the current environment validation result.
 */
export function getEnvValidation(): EnvValidationResult {
  return parseEnv(readRawEnv());
}

/**
 * Returns validated environment config or throws a descriptive error.
 */
export function requireEnv(): AppEnv {
  const result = getEnvValidation();
  if (!result.ok) {
    const details = result.issues.map((issue) => `${issue.key}: ${issue.message}`).join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  return result.data;
}
