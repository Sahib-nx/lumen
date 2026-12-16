import { useCallback, useEffect } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { BlurView } from 'expo-blur';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react-native';
import Animated, { FadeInUp, FadeOutUp, useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { hapticError, hapticLight, hapticSuccess } from '@/lib/haptics';
import { useToastStore } from '@/lib/toastStore';
import { useTheme } from '@/theme';
import { useBlurTarget } from './BlurTargetContext';
import { PressableScale } from './PressableScale';

export function ToastHost() {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const blurTarget = useBlurTarget();
  const current = useToastStore((state) => state.current);
  const dismiss = useToastStore((state) => state.dismiss);

  useEffect(() => {
    if (!current) {
      return undefined;
    }

    if (current.variant === 'success') {
      void hapticSuccess();
    } else if (current.variant === 'danger') {
      void hapticError();
    } else {
      void hapticLight();
    }

    const timer = setTimeout(dismiss, current.durationMs);
    return () => clearTimeout(timer);
  }, [current, dismiss]);

  const handleAction = useCallback(() => {
    if (!current) {
      return;
    }
    current.onAction?.();
    dismiss();
  }, [current, dismiss]);

  if (!current) {
    return null;
  }

  const accentColor =
    current.variant === 'success'
      ? theme.colors.success
      : current.variant === 'warning'
        ? theme.colors.warning
        : current.variant === 'danger'
          ? theme.colors.danger
          : theme.colors.accent;

  const Icon =
    current.variant === 'success'
      ? CheckCircle2
      : current.variant === 'warning'
        ? AlertTriangle
        : current.variant === 'danger'
          ? XCircle
          : Info;

  const useAndroidBlur = Platform.OS === 'android' && Boolean(blurTarget?.current);

  return (
    <View pointerEvents="box-none" style={[styles.host, { top: insets.top + 12 }]}>
      <Animated.View
        entering={reducedMotion ? undefined : FadeInUp.springify().damping(18)}
        exiting={reducedMotion ? undefined : FadeOutUp.duration(180)}
        style={[
          styles.toast,
          theme.shadows.subtleGlass,
          {
            borderRadius: theme.radius.button,
            borderColor: accentColor,
            backgroundColor: theme.colors.sheetBg,
          },
        ]}
      >
        <BlurView
          blurTarget={blurTarget ?? undefined}
          blurMethod={useAndroidBlur ? 'dimezisBlurViewSdk31Plus' : 'none'}
          intensity={35}
          tint={theme.colors.blurTint}
          style={StyleSheet.absoluteFill}
        />
        <Icon size={20} color={accentColor} strokeWidth={1.75} />
        <Text
          numberOfLines={2}
          style={[
            styles.message,
            { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiMedium },
          ]}
        >
          {current.message}
        </Text>
        {current.actionLabel ? (
          <PressableScale haptic="selection" onPress={handleAction} style={styles.actionBtn}>
            <Text
              style={[
                styles.actionLabel,
                { color: theme.colors.accent, fontFamily: theme.fontFamilies.uiSemiBold },
              ]}
            >
              {current.actionLabel}
            </Text>
          </PressableScale>
        ) : null}
        <PressableScale
          accessibilityLabel="Dismiss notification"
          haptic="light"
          onPress={dismiss}
          style={styles.closeBtn}
        >
          <X size={16} color={theme.colors.textSecondary} strokeWidth={1.75} />
        </PressableScale>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  host: {
    position: 'absolute',
    left: 16,
    right: 16,
    alignItems: 'center',
    zIndex: 100,
  },
  toast: {
    width: '100%',
    maxWidth: 520,
    minHeight: 54,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    overflow: 'hidden',
  },
  message: {
    flex: 1,
    fontSize: 14,
    lineHeight: 19,
  },
  actionBtn: {
    minHeight: 48,
    paddingHorizontal: 10,
    justifyContent: 'center',
  },
  actionLabel: {
    fontSize: 14,
  },
  closeBtn: {
    minHeight: 48,
    minWidth: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
