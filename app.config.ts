import type { ConfigContext, ExpoConfig } from 'expo/config';

import packageJson from './package.json';
import { calculateAndroidVersionCode } from './plugins/versionCode';

const DEFAULT_EAS_PROJECT_ID = 'c513d0fd-e525-4d73-a524-960d5c1d366d';

function extractEasProjectId(updatesUrl?: string): string {
  const explicit = process.env.EXPO_PUBLIC_EAS_PROJECT_ID?.trim();
  if (explicit) {
    return explicit;
  }
  const match = updatesUrl ? /u\.expo\.dev\/([0-9a-f-]+)/i.exec(updatesUrl) : null;
  return match?.[1] ?? DEFAULT_EAS_PROJECT_ID;
}

export default ({ config }: ConfigContext): ExpoConfig => {
  const version = packageJson.version;
  const versionCode = calculateAndroidVersionCode(version);
  const updatesUrl = process.env.EXPO_PUBLIC_UPDATES_URL?.trim() || undefined;
  const updatesChannel = process.env.EXPO_PUBLIC_UPDATES_CHANNEL?.trim() || 'production';
  const easProjectId = extractEasProjectId(updatesUrl);
  const explicitRuntimeVersion = process.env.EXPO_PUBLIC_RUNTIME_VERSION?.trim() || undefined;

  return {
    ...config,
    name: 'Lumen',
    slug: 'lumen',
    version,
    platforms: ['android', 'web'],
    orientation: 'default',
    icon: './assets/images/icon.png',
    scheme: 'lumen',
    userInterfaceStyle: 'automatic',
    runtimeVersion: explicitRuntimeVersion
      ? explicitRuntimeVersion
      : {
          policy: 'appVersion',
        },
    updates: updatesUrl
      ? {
          url: updatesUrl,
          enabled: true,
          checkAutomatically: 'ON_LOAD',
          fallbackToCacheTimeout: 0,
          requestHeaders: {
            'expo-channel-name': updatesChannel,
          },
        }
      : {
          enabled: false,
          checkAutomatically: 'NEVER',
        },
    extra: easProjectId
      ? {
          ...config.extra,
          eas: {
            projectId: easProjectId,
          },
        }
      : config.extra,
    android: {
      package: 'com.sahib.lumen',
      versionCode,
      googleServicesFile: process.env.GOOGLE_SERVICES_JSON || './google-services.json',
      adaptiveIcon: {
        backgroundColor: '#0F5C55',
        foregroundImage: './assets/images/android-icon-foreground.png',
        backgroundImage: './assets/images/android-icon-background.png',
        monochromeImage: './assets/images/android-icon-monochrome.png',
      },
      predictiveBackGestureEnabled: false,
    },
    plugins: [
      'expo-router',
      [
        'expo-splash-screen',
        {
          backgroundColor: '#F3F6F5',
          image: './assets/images/splash-icon.png',
          imageWidth: 96,
          dark: {
            backgroundColor: '#0F1F1E',
            image: './assets/images/splash-icon-dark.png',
          },
        },
      ],
      [
        'expo-font',
        {
          fonts: [
            './node_modules/@expo-google-fonts/manrope/400Regular/Manrope_400Regular.ttf',
            './node_modules/@expo-google-fonts/manrope/500Medium/Manrope_500Medium.ttf',
            './node_modules/@expo-google-fonts/manrope/600SemiBold/Manrope_600SemiBold.ttf',
            './node_modules/@expo-google-fonts/manrope/700Bold/Manrope_700Bold.ttf',
            './node_modules/@expo-google-fonts/manrope/800ExtraBold/Manrope_800ExtraBold.ttf',
          ],
        },
      ],
      [
        'expo-build-properties',
        {
          android: {
            kotlinVersion: '2.4.0',
          },
        },
      ],
      '@react-native-firebase/app',
      '@react-native-firebase/auth',
      '@react-native-firebase/app-check',
      '@react-native-firebase/crashlytics',
      '@react-native-google-signin/google-signin',
      'expo-camera',
      'expo-local-authentication',
      'expo-secure-store',
      'expo-sharing',
      [
        'expo-notifications',
        {
          color: '#0F5C55',
          defaultChannel: 'lumen-reminders',
        },
      ],
      [
        'expo-image-picker',
        {
          photosPermission: 'Allow Lumen to select receipt photos from your gallery.',
          cameraPermission: 'Allow Lumen to capture receipt photos.',
        },
      ],
      [
        'expo-speech-recognition',
        {
          microphonePermission: 'Allow Lumen to hear your voice expenses.',
          speechRecognitionPermission: 'Allow Lumen to convert voice expenses to text.',
          androidSpeechServicePackages: ['com.google.android.googlequicksearchbox'],
        },
      ],
      [
        'react-native-nitro-wakeword',
        {
          microphonePermission:
            'Allow Lumen to listen locally for "Hey Luma" while the app is open or when you enable background listening.',
          iosBackgroundAudio: false,
          androidForegroundService: false,
          modelsDir: 'assets/wakeword',
        },
      ],
      [
        'react-native-audio-api',
        {
          iosBackgroundMode: false,
          androidForegroundService: false,
          androidPermissions: ['android.permission.RECORD_AUDIO'],
        },
      ],
      [
        'expo-share-intent',
        {
          androidIntentFilters: ['image/*'],
          disableIOS: true,
        },
      ],
      './plugins/withLumenBrandAssets',
      './plugins/withAndroidSigning',
      './plugins/withApkInstaller',
      './plugins/withLumaBackgroundWakeWord',
    ],
    experiments: {
      typedRoutes: true,
      reactCompiler: true,
    },
  };
};
