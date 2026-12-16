const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

const WEB_SHIMS = {
  '@react-native-firebase/app': path.resolve(__dirname, 'src/web-shims/firebaseApp.js'),
  '@react-native-firebase/app-check': path.resolve(__dirname, 'src/web-shims/firebaseAppCheck.js'),
  '@react-native-firebase/auth': path.resolve(__dirname, 'src/web-shims/firebaseAuth.js'),
  '@react-native-firebase/crashlytics': path.resolve(__dirname, 'src/web-shims/firebaseCrashlytics.js'),
  '@react-native-firebase/firestore': path.resolve(__dirname, 'src/web-shims/firebaseFirestore.js'),
  '@react-native-google-signin/google-signin': path.resolve(__dirname, 'src/web-shims/googleSignin.js'),
  'react-native-mmkv': path.resolve(__dirname, 'src/web-shims/mmkv.js'),
  'react-native-skia': path.resolve(__dirname, 'src/web-shims/skiaAndCharts.js'),
  'victory-native': path.resolve(__dirname, 'src/web-shims/skiaAndCharts.js'),
  'expo-camera': path.resolve(__dirname, 'src/web-shims/expoCamera.js'),
  'expo-share-intent': path.resolve(__dirname, 'src/web-shims/expoShareIntent.js'),
  'expo-speech-recognition': path.resolve(__dirname, 'src/web-shims/expoSpeechRecognition.js'),
  'expo-local-authentication': path.resolve(__dirname, 'src/web-shims/expoLocalAuth.js'),
  'expo-secure-store': path.resolve(__dirname, 'src/web-shims/expoSecureStore.js'),
};

const defaultResolveRequest = config.resolver.resolveRequest;

config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (platform === 'web' && Object.prototype.hasOwnProperty.call(WEB_SHIMS, moduleName)) {
    return {
      filePath: WEB_SHIMS[moduleName],
      type: 'sourceFile',
    };
  }
  if (defaultResolveRequest) {
    return defaultResolveRequest(context, moduleName, platform);
  }
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
