import { useEffect, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  Manrope_400Regular,
  Manrope_500Medium,
  Manrope_600SemiBold,
  Manrope_700Bold,
  Manrope_800ExtraBold,
} from '@expo-google-fonts/manrope';
import { useFonts } from 'expo-font';
import { Stack, useRouter, useSegments, type Href } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { ShareIntentProvider, useShareIntentContext } from 'expo-share-intent';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AppLockGate, EnvConfigErrorScreen, ToastHost } from '@/components';
import { SplashFadeOverlay } from '@/components/SplashFadeOverlay';
import { startAuthListener, useAuthStore } from '@/features/auth/authStore';
import { useWakeWordLifecycle } from '@/features/luma-voice/useWakeWordLifecycle';
import {
  extractSharedImageFile,
  usePendingShareStore,
} from '@/features/share/shareStore';
import { InAppUpdatePrompt } from '@/features/updater/InAppUpdatePrompt';
import { useAppUpdaterLifecycle } from '@/features/updater/useAppUpdaterLifecycle';
import { hydrateGeminiKeyStatus } from '@/lib/ai';
import { getEnvValidation } from '@/lib/env';
import { initializeFirebaseServices, setCrashReportingUser } from '@/lib/firebase';
import { ThemeProvider, useTheme } from '@/theme';

const APP_BOOT_START_MS = Date.now();
void SplashScreen.preventAutoHideAsync();

function AppShell() {
  const { theme } = useTheme();
  const router = useRouter();
  const segments = useSegments();

  const authUser = useAuthStore((state) => state.user);
  const authInitialized = useAuthStore((state) => state.initialized);
  const onboardingDone = useAuthStore((state) => state.onboardingDone);
  const { hasShareIntent, shareIntent, resetShareIntent } = useShareIntentContext();
  const pendingImage = usePendingShareStore((state) => state.pendingImage);

  const [fontsLoaded, fontError] = useFonts({
    Manrope_400Regular,
    Manrope_500Medium,
    Manrope_600SemiBold,
    Manrope_700Bold,
    Manrope_800ExtraBold,
  });

  const envValidation = useMemo(() => getEnvValidation(), []);

  const firebaseInitError = useMemo(() => {
    if (!envValidation.ok) {
      return null;
    }
    try {
      initializeFirebaseServices(envValidation.data);
      return null;
    } catch (error: unknown) {
      return error instanceof Error ? error.message : String(error);
    }
  }, [envValidation]);

  useEffect(() => {
    void hydrateGeminiKeyStatus();
    if (!envValidation.ok || firebaseInitError) {
      return undefined;
    }
    return startAuthListener();
  }, [envValidation.ok, firebaseInitError]);

  useEffect(() => {
    setCrashReportingUser(authUser?.uid ?? null);
  }, [authUser?.uid]);

  const fontsReady = fontsLoaded || Boolean(fontError);
  const appReady =
    fontsReady && (!envValidation.ok || Boolean(firebaseInitError) || authInitialized);

  useAppUpdaterLifecycle(appReady && envValidation.ok && !firebaseInitError);

  useWakeWordLifecycle({
    enabled: Boolean(authUser) && onboardingDone && appReady && envValidation.ok && !firebaseInitError,
    onDetected: () => {
      if ((segments[0] as string) !== 'luma-voice') {
        router.push('/luma-voice' as Href);
      }
    },
  });

  useEffect(() => {
    if (appReady) {
      if (__DEV__) {
        console.info(`[Lumen Perf] Cold start ready in ${Date.now() - APP_BOOT_START_MS} ms`);
      }
      void SplashScreen.hideAsync();
    }
  }, [appReady]);

  useEffect(() => {
    if (!hasShareIntent) {
      return;
    }
    const extracted = extractSharedImageFile(shareIntent);
    if (extracted) {
      usePendingShareStore.getState().setPendingImage(extracted);
    }
    resetShareIntent();
  }, [hasShareIntent, resetShareIntent, shareIntent]);

  useEffect(() => {
    if (!appReady || !envValidation.ok || firebaseInitError) {
      return;
    }
    const rootSegment = segments[0];
    if (rootSegment === 'dev') {
      return;
    }
    if (!authUser) {
      if (rootSegment !== '(auth)') {
        router.replace('/(auth)/sign-in');
      }
      return;
    }
    if (!onboardingDone) {
      if (rootSegment !== 'onboarding' && rootSegment !== 'connect-gemini') {
        router.replace('/onboarding');
      }
      return;
    }
    if (pendingImage) {
      if (rootSegment !== 'share-preview' && rootSegment !== 'connect-gemini') {
        router.replace('/share-preview');
      }
      return;
    }
    if (rootSegment === '(auth)' || rootSegment === 'onboarding') {
      router.replace('/(tabs)');
    }
  }, [
    appReady,
    authUser,
    envValidation.ok,
    firebaseInitError,
    onboardingDone,
    pendingImage,
    router,
    segments,
  ]);

  if (!envValidation.ok) {
    return (
      <>
        <StatusBar style="light" />
        <EnvConfigErrorScreen issues={envValidation.issues} />
        <SplashFadeOverlay ready={appReady} />
      </>
    );
  }

  if (firebaseInitError) {
    return (
      <>
        <StatusBar style="light" />
        <EnvConfigErrorScreen
          title="Firebase Initialization Failed"
          subtitle="Environment variables are valid, but native Firebase failed to initialize."
          issues={[{ key: 'FIREBASE_NATIVE', message: firebaseInitError }]}
        />
        <SplashFadeOverlay ready={appReady} />
      </>
    );
  }

  return (
    <View style={[styles.flex, { backgroundColor: theme.colors.bg }]}>
      <StatusBar style={theme.isDark ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: theme.colors.bg },
        }}
      >
        <Stack.Screen name="(auth)" options={{ headerShown: false }} />
        <Stack.Screen name="onboarding" options={{ headerShown: false }} />
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="scan" options={{ headerShown: false, presentation: 'modal' }} />
        <Stack.Screen
          name="luma-voice"
          options={{ headerShown: false, presentation: 'fullScreenModal', animation: 'fade' }}
        />
        <Stack.Screen name="connect-gemini" options={{ headerShown: false, presentation: 'modal' }} />
        <Stack.Screen name="share-preview" options={{ headerShown: false, presentation: 'modal' }} />
        <Stack.Screen name="purchase-check" options={{ headerShown: false }} />
        <Stack.Screen name="season-planner" options={{ headerShown: false }} />
        <Stack.Screen name="udhaar" options={{ headerShown: false }} />
        <Stack.Screen name="price-book" options={{ headerShown: false }} />
        <Stack.Screen name="settings/categories" options={{ headerShown: false }} />
        <Stack.Screen name="settings/budgets" options={{ headerShown: false }} />
        <Stack.Screen name="settings/recurring" options={{ headerShown: false }} />
        <Stack.Screen name="dev/gallery" options={{ headerShown: false }} />
      </Stack>
      <ToastHost />
      <InAppUpdatePrompt />
      <AppLockGate active={Boolean(authUser) && appReady} />
      <SplashFadeOverlay ready={appReady} />
    </View>
  );
}

export default function RootLayout() {
  return (
    <ShareIntentProvider options={{ resetOnBackground: false }}>
      <GestureHandlerRootView style={styles.flex}>
        <SafeAreaProvider>
          <ThemeProvider>
            <AppShell />
          </ThemeProvider>
        </SafeAreaProvider>
      </GestureHandlerRootView>
    </ShareIntentProvider>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
});
