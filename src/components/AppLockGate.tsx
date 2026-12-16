import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, StyleSheet, Text, View } from 'react-native';
import { Lock } from 'lucide-react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { promptDeviceUnlock, useAppLockStore } from '@/features/security/appLock';
import { useTheme } from '@/theme';
import { AppButton } from './AppButton';
import { LumenMark } from './LumenLogo';

export interface AppLockGateProps {
  active: boolean;
}

export function AppLockGate({ active }: AppLockGateProps) {
  const { theme } = useTheme();
  const enabled = useAppLockStore((s) => s.enabled);
  const locked = useAppLockStore((s) => s.locked);
  const setLocked = useAppLockStore((s) => s.setLocked);

  const [unlocking, setUnlocking] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | undefined>(undefined);
  const appStateRef = useRef<string>(AppState.currentState || 'active');
  const autoPromptedRef = useRef(false);

  const handleUnlock = useCallback(async () => {
    if (unlocking) {
      return;
    }
    setUnlocking(true);
    setErrorMsg(undefined);
    const success = await promptDeviceUnlock('Unlock Lumen');
    setUnlocking(false);
    if (success) {
      setLocked(false);
    } else {
      setErrorMsg('Authentication was canceled or did not match. Try again.');
    }
  }, [setLocked, unlocking]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      const prev = appStateRef.current;
      appStateRef.current = nextState;
      if (active && enabled && (prev === 'background' || prev === 'inactive') && nextState === 'active') {
        autoPromptedRef.current = false;
        setLocked(true);
      }
    });
    return () => subscription.remove();
  }, [active, enabled, setLocked]);

  useEffect(() => {
    if (active && enabled && locked && !autoPromptedRef.current) {
      autoPromptedRef.current = true;
      void handleUnlock();
    }
  }, [active, enabled, handleUnlock, locked]);

  if (!active || !enabled || !locked) {
    return null;
  }

  return (
    <SafeAreaView
      accessibilityViewIsModal
      style={[StyleSheet.absoluteFill, styles.overlay, { backgroundColor: theme.colors.bg }]}
    >
      <View style={styles.content}>
        <LumenMark size={56} />
        <View style={[styles.lockBadge, { backgroundColor: theme.colors.surfaceSecondary }]}>
          <Lock color={theme.colors.primary} size={18} strokeWidth={1.75} />
          <Text
            maxFontSizeMultiplier={2}
            style={[
              styles.lockText,
              { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiBold },
            ]}
          >
            Lumen is locked
          </Text>
        </View>
        <Text
          maxFontSizeMultiplier={2}
          style={[
            styles.sub,
            { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
          ]}
        >
          Verify with your fingerprint, face, or device PIN to view your finances.
        </Text>
        {errorMsg ? (
          <Text
            maxFontSizeMultiplier={2}
            style={[
              styles.err,
              {
                color: theme.isDark ? theme.colors.textPrimary : theme.colors.coral,
                fontFamily: theme.fontFamilies.uiMedium,
              },
            ]}
          >
            {errorMsg}
          </Text>
        ) : null}
        <AppButton
          accessibilityLabel="Unlock Lumen with biometrics or device PIN"
          fullWidth
          label="Unlock Lumen"
          onPress={() => void handleUnlock()}
          state={unlocking ? 'loading' : 'idle'}
          variant="primary"
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  overlay: {
    zIndex: 120,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  content: {
    width: '100%',
    maxWidth: 380,
    alignItems: 'center',
    gap: 14,
  },
  lockBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
  },
  lockText: { fontSize: 16 },
  sub: { fontSize: 14, textAlign: 'center', lineHeight: 21 },
  err: { fontSize: 13, textAlign: 'center' },
});
