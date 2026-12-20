import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Check, Mic, MicOff, Sparkles, X } from 'lucide-react-native';
import { useSharedValue } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppButton, PressableScale } from '@/components';
import { useBudgets } from '@/features/budgets/api';
import { useCategories } from '@/features/categories/api';
import { useProfile } from '@/features/profile/api';
import { useAppLockStore } from '@/features/security/appLock';
import { hapticLight, hapticSelection, hapticSuccess } from '@/lib/haptics';
import { showToast } from '@/lib/toastStore';
import { getMonthKey } from '@/lib/utils/date';
import { useTheme } from '@/theme';

import { LUMA_VOICE_COLORS } from './LumaAudioVisualizer';
import { clearWakeDetectedNotification, isDeviceLocked } from './lumaWakeWordService';
import { LumaWebViewOrb, type LumaWebViewOrbHandle } from './orb/LumaWebViewOrb';
import { useLumaVoiceSettingsStore } from './lumaVoiceSettingsStore';
import {
  LumaVoiceSessionManager,
  type LumaSessionSnapshot,
  type LumaVisualState,
} from './lumaVoiceSessionManager';
import { releaseWakeWordAudio } from './wakeWordCoordinator';

const ORB_BG = '#060310';

function getStatusLabel(state: LumaVisualState, muted: boolean): string {
  if (muted && (state === 'listening' || state === 'user_speaking')) {
    return 'Microphone muted';
  }
  switch (state) {
    case 'connecting':
      return 'Connecting to Luma…';
    case 'listening':
      return 'Listening';
    case 'user_speaking':
      return 'Hearing you…';
    case 'thinking':
      return 'Thinking…';
    case 'luma_speaking':
      return 'Luma is speaking';
    case 'interrupted':
      return 'Listening…';
    case 'error':
      return 'Voice paused';
    default:
      return 'Ready';
  }
}

export function LumaVoiceScreen() {
  const { theme } = useTheme();
  const router = useRouter();
  const currentMonth = useMemo(() => getMonthKey(), []);
  const { profile } = useProfile();
  const { categories } = useCategories();
  const { budgets } = useBudgets(currentMonth);

  const liveModel = useLumaVoiceSettingsStore((s) => s.liveModel);
  const voiceName = useLumaVoiceSettingsStore((s) => s.voiceName);
  const setSessionActive = useLumaVoiceSettingsStore((s) => s.setSessionActive);
  const appLocked = useAppLockStore((s) => s.enabled && s.locked);

  const inputLevel = useSharedValue(0);
  const outputLevel = useSharedValue(0);
  const orbRef = useRef<LumaWebViewOrbHandle | null>(null);

  const [snapshot, setSnapshot] = useState<LumaSessionSnapshot>({
    state: 'idle',
    muted: false,
    userTranscript: '',
    lumaTranscript: '',
    pendingAction: null,
    lastSavedMessage: null,
    errorKind: null,
    errorMessage: null,
  });

  const [deviceLocked, setDeviceLocked] = useState(false);
  const managerRef = useRef<LumaVoiceSessionManager | null>(null);
  const latestContextRef = useRef({ profile, categories, budgets });

  useEffect(() => {
    let mounted = true;
    const syncDeviceLock = () => {
      void isDeviceLocked().then((locked) => {
        if (mounted) {
          setDeviceLocked(locked);
        }
      });
    };
    syncDeviceLock();
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        syncDeviceLock();
      }
    });
    return () => {
      mounted = false;
      sub.remove();
    };
  }, []);

  useEffect(() => {
    latestContextRef.current = { profile, categories, budgets };
    managerRef.current?.updateLiveFinanceContext(profile, categories, budgets);
  }, [budgets, categories, profile]);

  const endConversation = useCallback(() => {
    void hapticLight();
    void managerRef.current?.stop();
    setSessionActive(false);
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(tabs)');
    }
  }, [router, setSessionActive]);

  useEffect(() => {
    clearWakeDetectedNotification();
    if (appLocked || deviceLocked) {
      // Wait until device keyguard AND biometric/PIN App Lock complete before opening mic or Gemini Live.
      void releaseWakeWordAudio();
      return undefined;
    }

    let cancelled = false;
    let sessionStarted = false;
    let sawActive = AppState.currentState === 'active';
    const manager = new LumaVoiceSessionManager();
    managerRef.current = manager;
    setSessionActive(true);

    const startSessionNow = () => {
      if (cancelled || sessionStarted) {
        return;
      }
      sessionStarted = true;
      void (async () => {
        await releaseWakeWordAudio();
        if (cancelled) {
          return;
        }
        const { profile: p, categories: c, budgets: b } = latestContextRef.current;
        await manager.start({
          profile: p,
          categories: c,
          budgets: b,
          model: liveModel,
          voiceName,
          callbacks: {
            onSnapshot: (patch) => {
              setSnapshot((prev) => ({ ...prev, ...patch }));
            },
            onInputLevel: (lvl) => {
              inputLevel.value = lvl;
              orbRef.current?.pushInputLevel(lvl);
            },
            onOutputLevel: (lvl) => {
              outputLevel.value = lvl;
              orbRef.current?.pushOutputLevel(lvl);
            },
          },
        });
      })();
    };

    if (sawActive) {
      startSessionNow();
    }

    // Never leave live mic or GPU orb active when backgrounding Lumen.
    // Wait for 'active' when cold-launched from a wake notification tap instead of aborting early.
    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        sawActive = true;
        startSessionNow();
        return;
      }
      if (sawActive) {
        orbRef.current?.setPaused(true);
        void manager.stop();
        setSessionActive(false);
        if (router.canGoBack()) {
          router.back();
        }
      }
    });

    const currentOrbRef = orbRef;
    return () => {
      cancelled = true;
      appStateSub.remove();
      currentOrbRef.current?.setPaused(true);
      void manager.stop();
      setSessionActive(false);
      managerRef.current = null;
    };
  }, [appLocked, deviceLocked, inputLevel, liveModel, outputLevel, router, setSessionActive, voiceName]);

  const handleToggleMute = useCallback(() => {
    void hapticSelection();
    managerRef.current?.setMuted(!snapshot.muted);
  }, [snapshot.muted]);

  const handleConfirmPending = useCallback(() => {
    void hapticSuccess();
    managerRef.current?.confirmPendingActionFromUi();
  }, []);

  const handleCancelPending = useCallback(() => {
    void hapticLight();
    managerRef.current?.cancelPendingActionFromUi();
  }, []);

  const handleRetry = useCallback(() => {
    const { profile: p, categories: c, budgets: b } = latestContextRef.current;
    void managerRef.current?.start({
      profile: p,
      categories: c,
      budgets: b,
      model: liveModel,
      voiceName,
      callbacks: {
        onSnapshot: (patch) => setSnapshot((prev) => ({ ...prev, ...patch })),
        onInputLevel: (lvl) => {
          inputLevel.value = lvl;
          orbRef.current?.pushInputLevel(lvl);
        },
        onOutputLevel: (lvl) => {
          outputLevel.value = lvl;
          orbRef.current?.pushOutputLevel(lvl);
        },
      },
    });
  }, [inputLevel, liveModel, outputLevel, voiceName]);

  const handleInterrupt = useCallback(() => {
    if (snapshot.state === 'luma_speaking') {
      void hapticLight();
      managerRef.current?.handleBargeIn();
    }
  }, [snapshot.state]);

  const isMicActive =
    !snapshot.muted &&
    (snapshot.state === 'listening' ||
      snapshot.state === 'user_speaking' ||
      snapshot.state === 'thinking');

  const statusLabel = getStatusLabel(snapshot.state, snapshot.muted);
  const transcriptText =
    snapshot.state === 'error'
      ? snapshot.errorMessage
      : snapshot.lastSavedMessage
        ? snapshot.lastSavedMessage
        : snapshot.lumaTranscript || snapshot.userTranscript || '';

  return (
    <View style={styles.root}>
      <StatusBar style="light" />

      <View style={StyleSheet.absoluteFill}>
        <LumaWebViewOrb
          ref={orbRef}
          inputLevel={inputLevel}
          muted={snapshot.muted}
          outputLevel={outputLevel}
          visualState={snapshot.state}
        />
      </View>

      <SafeAreaView pointerEvents="box-none" style={styles.overlay}>
        <View pointerEvents="box-none" style={styles.topRow}>
          <View style={styles.brandBadge}>
            <View style={styles.yellowDot}>
              <Sparkles color={ORB_BG} size={12} strokeWidth={2.2} />
            </View>
            <Text style={[styles.brandText, { fontFamily: theme.fontFamilies.uiSemiBold }]}>
              Luma Live
            </Text>
          </View>

          <View style={[styles.micBadge, isMicActive ? styles.micBadgeActive : styles.micBadgeOff]}>
            <View
              style={[
                styles.micDot,
                {
                  backgroundColor: isMicActive
                    ? '#c4b5fd'
                    : snapshot.muted
                      ? LUMA_VOICE_COLORS.yellow
                      : 'rgba(233, 213, 255, 0.35)',
                },
              ]}
            />
            <Text style={[styles.micBadgeText, { fontFamily: theme.fontFamilies.uiMedium }]}>
              {isMicActive ? 'Mic active' : snapshot.muted ? 'Muted' : 'Mic off'}
            </Text>
          </View>
        </View>

        <PressableScale
          accessibilityLabel={
            snapshot.state === 'luma_speaking'
              ? 'Tap to interrupt Luma and speak'
              : 'Luma live orb'
          }
          disabled={snapshot.state !== 'luma_speaking'}
          onPress={handleInterrupt}
          style={styles.orbTapArea}
        >
          {snapshot.state === 'luma_speaking' ? (
            <Text
              maxFontSizeMultiplier={2}
              style={[styles.interruptHint, { fontFamily: theme.fontFamilies.uiMedium }]}
            >
              Tap orb to interrupt
            </Text>
          ) : null}
        </PressableScale>

        <View pointerEvents="box-none" style={styles.bottomStack}>
          {snapshot.state === 'error' ||
          snapshot.lastSavedMessage ||
          transcriptText ? (
            <View pointerEvents="none" style={styles.transcriptPill}>
              <Text
                maxFontSizeMultiplier={2}
                numberOfLines={3}
                style={[
                  styles.transcriptText,
                  {
                    fontFamily: theme.fontFamilies.uiRegular,
                    color:
                      snapshot.state === 'error'
                        ? '#F2B8B5'
                        : snapshot.lastSavedMessage
                          ? '#99f6e4'
                          : 'rgba(233, 213, 255, 0.92)',
                  },
                ]}
              >
                {snapshot.state === 'error' ? snapshot.errorMessage || statusLabel : transcriptText}
              </Text>
            </View>
          ) : null}

          {snapshot.pendingAction ? (
            <View style={styles.confirmBox}>
              <Text
                maxFontSizeMultiplier={2}
                style={[styles.confirmPrompt, { fontFamily: theme.fontFamilies.uiMedium }]}
              >
                {snapshot.pendingAction.prompt}
              </Text>
              <View style={styles.confirmActions}>
                <View style={styles.confirmBtnWrap}>
                  <AppButton
                    fullWidth
                    label="Cancel"
                    onPress={handleCancelPending}
                    variant="ghost"
                  />
                </View>
                <View style={styles.confirmBtnWrap}>
                  <AppButton
                    fullWidth
                    icon={<Check color={ORB_BG} size={16} strokeWidth={2.2} />}
                    label="Confirm & Add"
                    onPress={handleConfirmPending}
                    variant="primary"
                  />
                </View>
              </View>
            </View>
          ) : null}

          {snapshot.state === 'error' ? (
            <View style={styles.errorActions}>
              {snapshot.errorKind === 'missing_key' || snapshot.errorKind === 'invalid_key' ? (
                <AppButton
                  label="Connect Gemini"
                  onPress={() => {
                    endConversation();
                    router.push('/connect-gemini');
                  }}
                  variant="primary"
                />
              ) : (
                <AppButton label="Try again" onPress={handleRetry} variant="primary" />
              )}
              <AppButton
                label="Use Text AI"
                onPress={() => {
                  showToast({ message: 'Switched back to Lumen Home AI', variant: 'info' });
                  endConversation();
                }}
                variant="secondary"
              />
            </View>
          ) : null}

          <View style={styles.controlsRow}>
            <PressableScale
              accessibilityLabel={snapshot.muted ? 'Unmute microphone' : 'Mute microphone'}
              accessibilityState={{ selected: snapshot.muted }}
              onPress={handleToggleMute}
              style={[
                styles.controlBtn,
                snapshot.muted ? styles.controlBtnMuted : styles.controlBtnNeutral,
              ]}
            >
              {snapshot.muted ? (
                <MicOff color={LUMA_VOICE_COLORS.yellow} size={24} strokeWidth={1.85} />
              ) : (
                <Mic color="#f3e8ff" size={24} strokeWidth={1.85} />
              )}
            </PressableScale>

            <PressableScale
              accessibilityLabel="End Luma voice conversation"
              onPress={endConversation}
              style={[styles.controlBtn, styles.endBtn]}
            >
              <X color="#FFFFFF" size={26} strokeWidth={2.2} />
            </PressableScale>
          </View>
        </View>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: ORB_BG,
  },
  overlay: {
    flex: 1,
    justifyContent: 'space-between',
    paddingHorizontal: 22,
    paddingTop: 10,
    paddingBottom: 24,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  brandBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  yellowDot: {
    width: 22,
    height: 22,
    borderRadius: 6,
    backgroundColor: LUMA_VOICE_COLORS.yellow,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandText: {
    color: '#e9d5ff',
    fontSize: 16,
  },
  micBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  micBadgeActive: {
    borderColor: 'rgba(196, 181, 253, 0.45)',
    backgroundColor: 'rgba(88, 28, 135, 0.32)',
  },
  micBadgeOff: {
    borderColor: 'rgba(233, 213, 255, 0.2)',
    backgroundColor: 'rgba(15, 10, 28, 0.48)',
  },
  micDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  micBadgeText: {
    color: '#e9d5ff',
    fontSize: 12,
  },
  orbTapArea: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'flex-start',
    paddingTop: 18,
  },
  interruptHint: {
    color: 'rgba(233, 213, 255, 0.72)',
    fontSize: 12,
    letterSpacing: 0.4,
    backgroundColor: 'rgba(12, 6, 26, 0.45)',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    overflow: 'hidden',
  },
  bottomStack: {
    alignItems: 'center',
    gap: 12,
  },
  transcriptPill: {
    maxWidth: 340,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 14,
    backgroundColor: 'rgba(6, 3, 16, 0.62)',
    borderWidth: 1,
    borderColor: 'rgba(216, 190, 255, 0.16)',
    marginBottom: 42,
  },
  transcriptText: {
    fontSize: 13.5,
    lineHeight: 19,
    textAlign: 'center',
  },
  confirmBox: {
    width: '100%',
    maxWidth: 340,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255, 209, 102, 0.45)',
    backgroundColor: 'rgba(12, 6, 28, 0.9)',
    padding: 14,
    gap: 12,
  },
  confirmPrompt: {
    color: '#f3e8ff',
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
  confirmActions: {
    flexDirection: 'row',
    gap: 10,
  },
  confirmBtnWrap: {
    flex: 1,
  },
  errorActions: {
    flexDirection: 'row',
    gap: 10,
    flexWrap: 'wrap',
    justifyContent: 'center',
  },
  controlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 28,
    paddingTop: 6,
  },
  controlBtn: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  controlBtnNeutral: {
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(216, 190, 255, 0.28)',
  },
  controlBtnMuted: {
    backgroundColor: 'rgba(255, 209, 102, 0.18)',
    borderWidth: 1,
    borderColor: 'rgba(255, 209, 102, 0.55)',
  },
  endBtn: {
    backgroundColor: LUMA_VOICE_COLORS.coral,
  },
});
