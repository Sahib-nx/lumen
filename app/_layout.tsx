import { useMemo } from 'react';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { EnvConfigErrorScreen } from '@/components/EnvConfigErrorScreen';
import { getEnvValidation } from '@/lib/env';
import { initializeFirebaseServices } from '@/lib/firebase';

export default function RootLayout() {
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

  if (!envValidation.ok) {
    return (
      <SafeAreaProvider>
        <StatusBar style="light" />
        <EnvConfigErrorScreen issues={envValidation.issues} />
      </SafeAreaProvider>
    );
  }

  if (firebaseInitError) {
    return (
      <SafeAreaProvider>
        <StatusBar style="light" />
        <EnvConfigErrorScreen
          title="Firebase Initialization Failed"
          subtitle="Environment variables are valid, but native Firebase failed to initialize."
          issues={[{ key: 'FIREBASE_NATIVE', message: firebaseInitError }]}
        />
      </SafeAreaProvider>
    );
  }

  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: '#0B0820' },
        }}
      />
    </SafeAreaProvider>
  );
}
