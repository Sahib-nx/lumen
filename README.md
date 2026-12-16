# Lumen

Zero-effort, AI-powered expense tracker for Android phones and tablets (`com.sahib.lumen`).

## Project Structure

- `app/` — Expo Router screens and layouts
- `src/components/` — Shared UI kit
- `src/features/` — Feature modules
- `src/lib/` — Firebase, AI, and utility modules
- `src/theme/` — Midnight Aurora Glass tokens
- `src/hooks/` — Reusable hooks
- `src/types/` — Shared TypeScript types
- `plugins/` — Expo config plugins (including Android release signing)

## Local Setup & Checks

1. Copy `.env.example` to `.env` and fill in your `EXPO_PUBLIC_FIREBASE_*` values from Firebase Console.
2. Place `google-services.json` in the project root (not committed to Git).
3. Run checks:

```bash
npm ci
npm run typecheck
npm run lint
npm test
```

## How to Commit

Commits are validated locally with **Husky** and **commitlint** using [Conventional Commits](https://www.conventionalcommits.org/). Non-conforming commit messages are rejected before the commit is created.

Examples:

```bash
git commit -m "feat: add natural language expense parser"
git commit -m "fix: prevent duplicate toast on offline sync"
git commit -m "perf: memoize transaction list row component"
git commit -m "chore: update dependencies"
git commit -m "feat!: redesign Firestore transaction schema"
```

Version bumps from commit types on `main`:

- `fix:` / `perf:` → **patch** (`1.0.1`)
- `feat:` → **minor** (`1.1.0`)
- `feat!:` or `BREAKING CHANGE:` → **major** (`2.0.0`)
- `chore:`, `docs:`, `test:`, `ci:`, `refactor:` → **no release**

## How a Release Happens

1. Every pull request and branch push runs `.github/workflows/ci.yml` (`npm ci`, `tsc --noEmit`, `expo lint`, `jest`).
2. Every push to `main` runs `.github/workflows/release.yml`:
   - **Job `release`**: runs `semantic-release`. If there are no releasable commits (for example, only `chore:` commits), the workflow stops without building an APK.
   - **Job `build-apk`** (only when a new version is released, or when triggered manually via **Actions → Release & Build Android APK → Run workflow**):
     - Checks out the newly created release tag.
     - Decodes `GOOGLE_SERVICES_JSON_BASE64` → `google-services.json` and `ANDROID_KEYSTORE_BASE64` → `lumen-release.keystore`.
     - Runs `npx expo prebuild --platform android --clean` and `./gradlew assembleRelease` using `KEYSTORE_PATH`, `KEYSTORE_PASSWORD`, `KEY_ALIAS`, and `KEY_PASSWORD`.
     - Renames the signed APK to `lumen-v<version>.apk`, attaches it to the GitHub Release, and uploads it as a workflow artifact.

### Required GitHub Repository Secrets

Configure these under **Settings → Secrets and variables → Actions**:

- `GOOGLE_SERVICES_JSON_BASE64` — base64-encoded `google-services.json`
- `ANDROID_KEYSTORE_BASE64` — base64-encoded Android release `.keystore`
- `KEYSTORE_PASSWORD` — keystore password
- `KEY_ALIAS` — signing key alias
- `KEY_PASSWORD` — signing key password
- `EXPO_PUBLIC_FIREBASE_API_KEY` — Firebase API key
- `EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN` — Firebase auth domain
- `EXPO_PUBLIC_FIREBASE_PROJECT_ID` — Firebase project ID
- `EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET` — Firebase storage bucket
- `EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID` — Firebase messaging sender ID
- `EXPO_PUBLIC_FIREBASE_APP_ID` — Firebase app ID
- `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` *(optional)* — Google Sign-In OAuth Web Client ID
- `EXPO_PUBLIC_GEMINI_MODEL` *(optional)* — Gemini model name (defaults to `gemini-2.5-flash`)
- `EXPO_PUBLIC_FIREBASE_APP_CHECK_DEBUG_TOKEN` *(optional)* — App Check debug token for dev builds

## Firestore Rules & Indexes

Deploy or paste [firestore.rules](firestore.rules) and [firestore.indexes.json](firestore.indexes.json) to your Firebase project:

- **Firebase CLI:**
  ```bash
  firebase deploy --only firestore:rules,firestore:indexes
  ```
- **Firebase Console:**
  1. Open **Firestore Database → Rules**, paste the contents of `firestore.rules`, and click **Publish**.
  2. Open **Firestore Database → Indexes**, add the composite indexes defined in `firestore.indexes.json` (or click the index creation link logged by Firestore if prompted).

## Where to Download the APK

- **GitHub Releases (recommended):** Open the repository's **Releases** page, pick a release tag (such as `v1.0.0`), and download `lumen-v<version>.apk` from **Assets**.
- **GitHub Actions Artifacts:** Open **Actions → Release & Build Android APK**, select a completed run (including manual `workflow_dispatch` runs), and download the `lumen-v<version>.apk` artifact.
