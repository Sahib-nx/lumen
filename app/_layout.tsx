import { useEffect, useMemo, useRef, type ComponentRef } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
} from '@expo-google-fonts/inter';
import {
  SpaceGrotesk_500Medium,
  SpaceGrotesk_600SemiBold,
  SpaceGrotesk_700Bold,
} from '@expo-google-fonts/space-grotesk';
import { BlurTargetView } from 'expo-blur';
import { useFonts } from 'expo-font';
import { Stack, useRouter, useSegments } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import {
  AuroraBackground,
  BlurTargetProvider,
  EnvConfigErrorScreen,
  ToastHost,
} from '@/components';
import { SplashFadeOverlay } from '@/components/SplashFadeOverlay';
import { startAuthListener, useAuthStore } from '@/features/auth/authStore';
import { getEnvValidation } from '@/lib/env';
import { initializeFirebaseServices } from '@/lib/firebase';
import { ThemeProvider, useTheme } from '@/theme';

void SplashScreen.preventAutoHideAsync();

function AppShell() {
  const { theme } = useTheme();
  const router = useRouter();
  const segments = useSegments();
  const blurTargetRef = useRef<ComponentRef<typeof View> | null>(null);

  const authUser = useAuthStore((state) => state.user);
  const authInitialized = useAuthStore((state) => state.initialized);
  const onboardingDone = useAuthStore((state) => state.onboardingDone);

  const [fontsLoaded, fontError] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
    SpaceGrotesk_500Medium,
    SpaceGrotesk_600SemiBold,
    SpaceGrotesk_700Bold,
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
    if (!envValidation.ok || firebaseInitError) {
      return undefined;
    }
    return startAuthListener();
  }, [envValidation.ok, firebaseInitError]);

  const fontsReady = fontsLoaded || Boolean(fontError);
  const appReady =
    fontsReady && (!envValidation.ok || Boolean(firebaseInitError) || authInitialized);

  useEffect(() => {
    if (appReady) {
      void SplashScreen.hideAsync();
    }
  }, [appReady]);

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
      if (rootSegment !== 'onboarding') {
        router.replace('/onboarding');
      }
      return;
    }
    if (rootSegment === '(auth)' || rootSegment === 'onboarding') {
      router.replace('/(tabs)');
    }
  }, [appReady, authUser, envValidation.ok, firebaseInitError, onboardingDone, router, segments]);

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
    <BlurTargetProvider value={blurTargetRef}>
      <StatusBar style={theme.isDark ? 'light' : 'dark'} />
      <View style={[styles.flex, { backgroundColor: theme.colors.bg }]}>
        <BlurTargetView ref={blurTargetRef} style={StyleSheet.absoluteFill}>
          <AuroraBackground />
        </BlurTargetView>
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: 'transparent' },
          }}
        >
          <Stack.Screen name="(auth)" options={{ headerShown: false }} />
          <Stack.Screen name="onboarding" options={{ headerShown: false }} />
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="scan" options={{ headerShown: false, presentation: 'modal' }} />
          <Stack.Screen name="settings/categories" options={{ headerShown: false }} />
          <Stack.Screen name="settings/budgets" options={{ headerShown: false }} />
          <Stack.Screen name="dev/gallery" options={{ headerShown: false }} />
        </Stack>
        <ToastHost />
        <SplashFadeOverlay ready={appReady} />
      </View>
    </BlurTargetProvider>
  );
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={styles.flex}>
      <SafeAreaProvider>
        <ThemeProvider>
          <AppShell />
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
});
