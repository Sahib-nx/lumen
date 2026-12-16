import type { ConfigContext, ExpoConfig } from 'expo/config';

import packageJson from './package.json';
import { calculateAndroidVersionCode } from './plugins/versionCode';

export default ({ config }: ConfigContext): ExpoConfig => {
  const version = packageJson.version;
  const versionCode = calculateAndroidVersionCode(version);

  return {
    ...config,
    name: 'Lumen',
    slug: 'lumen',
    version,
    platforms: ['android'],
    orientation: 'default',
    icon: './assets/images/icon.png',
    scheme: 'lumen',
    userInterfaceStyle: 'automatic',
    android: {
      package: 'com.sahib.lumen',
      versionCode,
      googleServicesFile: process.env.GOOGLE_SERVICES_JSON || './google-services.json',
      adaptiveIcon: {
        backgroundColor: '#0B0820',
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
          backgroundColor: '#0B0820',
          image: './assets/images/splash-icon.png',
          imageWidth: 76,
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
      '@react-native-google-signin/google-signin',
      'expo-camera',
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
      './plugins/withAndroidSigning',
    ],
    experiments: {
      typedRoutes: true,
      reactCompiler: true,
    },
  };
};
