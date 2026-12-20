import { useEffect, useState } from 'react';
import { useRouter, type Href } from 'expo-router';
import { AudioLines, BatteryCharging, Mic, ShieldCheck, Sparkles } from 'lucide-react-native';
import { PermissionsAndroid, Platform, StyleSheet, Text, View, AppState } from 'react-native';

import { AppButton, Card, Chip } from '@/components';
import {
  canDrawOverlays,
  isBackgroundServiceAvailable,
  isIgnoringBatteryOptimizations,
  openBatteryOptimizationSettings,
  openOverlayPermissionSettings,
} from '@/features/luma-voice/lumaWakeWordService';
import {
  GEMINI_LIVE_MODEL_OPTIONS,
  GEMINI_LIVE_VOICE_OPTIONS,
  useLumaVoiceSettingsStore,
} from '@/features/luma-voice/lumaVoiceSettingsStore';
import type { WakeWordEngineStatus } from '@/features/luma-voice/wakeWordTypes';
import { requestNotificationPermission } from '@/lib/notifications/dailyPulse';
import { showToast } from '@/lib/toastStore';
import { useTheme } from '@/theme';

function describeStatus(
  status: WakeWordEngineStatus,
  enabled: boolean,
  backgroundEnabled: boolean,
  backgroundActive: boolean
): string {
  if (!enabled) {
    return 'Off · tap Talk to Luma anytime';
  }
  switch (status) {
    case 'listening':
      if (backgroundEnabled && backgroundActive) {
        return 'Listening locally for "Hey Luma" (background & lock-screen active)';
      }
      return 'Listening locally for "Hey Luma" (foreground only)';
    case 'model_missing':
      return 'Custom hey_luma.onnx not trained yet — see training/hey_luma/train_hey_luma.ipynb';
    case 'permission_denied':
      return 'Microphone permission required for wake-word detection';
    case 'unavailable':
      return 'Requires the Android dev or production build';
    case 'error':
      return 'Wake-word listener encountered an issue';
    case 'ready':
      return 'Engine ready';
    default:
      return backgroundEnabled && backgroundActive
        ? 'Background listening service active'
        : 'Paused (resumes while Lumen is open)';
  }
}

async function requestMicPermissionAndroid(): Promise<boolean> {
  if (Platform.OS !== 'android') {
    return false;
  }
  const already = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO);
  if (already) {
    return true;
  }
  const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO, {
    title: 'Allow Microphone Access',
    message:
      'Lumen uses your microphone locally on-device to detect "Hey Luma". Wake-word audio is never uploaded.',
    buttonPositive: 'Allow',
    buttonNegative: 'Cancel',
  });
  return result === PermissionsAndroid.RESULTS.GRANTED;
}

export function LumaVoiceSettingsCard() {
  const { theme } = useTheme();
  const router = useRouter();
  const wakeWordEnabled = useLumaVoiceSettingsStore((s) => s.wakeWordEnabled);
  const backgroundWakeWordEnabled = useLumaVoiceSettingsStore((s) => s.backgroundWakeWordEnabled);
  const autoOpenEnabled = useLumaVoiceSettingsStore((s) => s.autoOpenEnabled);
  const wakeScreenOnLockEnabled = useLumaVoiceSettingsStore((s) => s.wakeScreenOnLockEnabled);
  const backgroundServiceActive = useLumaVoiceSettingsStore((s) => s.backgroundServiceActive);
  const wakeWordStatus = useLumaVoiceSettingsStore((s) => s.wakeWordStatus);
  const wakeWordError = useLumaVoiceSettingsStore((s) => s.wakeWordError);
  const liveModel = useLumaVoiceSettingsStore((s) => s.liveModel);
  const voiceName = useLumaVoiceSettingsStore((s) => s.voiceName);
  const setWakeWordEnabled = useLumaVoiceSettingsStore((s) => s.setWakeWordEnabled);
  const setBackgroundWakeWordEnabled = useLumaVoiceSettingsStore(
    (s) => s.setBackgroundWakeWordEnabled
  );
  const setAutoOpenEnabled = useLumaVoiceSettingsStore((s) => s.setAutoOpenEnabled);
  const setWakeScreenOnLockEnabled = useLumaVoiceSettingsStore((s) => s.setWakeScreenOnLockEnabled);
  const setLiveModel = useLumaVoiceSettingsStore((s) => s.setLiveModel);
  const setVoiceName = useLumaVoiceSettingsStore((s) => s.setVoiceName);

  const [showBgDisclosure, setShowBgDisclosure] = useState(false);
  const [showAutoOpenDisclosure, setShowAutoOpenDisclosure] = useState(false);
  const [enablingBg, setEnablingBg] = useState(false);
  const [ignoringBattery, setIgnoringBattery] = useState<boolean | null>(null);
  const [overlayAllowed, setOverlayAllowed] = useState<boolean | null>(null);

  const bgServiceSupported = isBackgroundServiceAvailable();

  useEffect(() => {
    if (!bgServiceSupported) {
      return undefined;
    }
    const refreshSystemAccess = () => {
      void isIgnoringBatteryOptimizations().then(setIgnoringBattery);
      void canDrawOverlays().then(setOverlayAllowed);
    };
    refreshSystemAccess();
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        refreshSystemAccess();
      }
    });
    return () => sub.remove();
  }, [bgServiceSupported, backgroundWakeWordEnabled]);

  const handleToggle = (next: boolean) => {
    setShowBgDisclosure(false);
    setWakeWordEnabled(next);
    showToast({
      message: next
        ? 'Hey Luma foreground listening enabled'
        : 'Hey Luma wake-word turned off',
      variant: 'info',
    });
  };

  const handleSelectBackgroundOff = () => {
    setShowBgDisclosure(false);
    setBackgroundWakeWordEnabled(false);
    showToast({
      message: 'Background listening turned off (foreground mode preserved)',
      variant: 'info',
    });
  };

  const handleRequestEnableBackground = () => {
    if (!bgServiceSupported) {
      showToast({
        message: 'Rebuild the Android dev APK to enable background listening.',
        variant: 'info',
      });
      return;
    }
    setShowBgDisclosure(true);
  };

  const handleConfirmEnableBackground = async () => {
    setEnablingBg(true);
    try {
      const micGranted = await requestMicPermissionAndroid();
      if (!micGranted) {
        showToast({
          message: 'Microphone permission is required for background "Hey Luma".',
          variant: 'danger',
        });
        return;
      }
      const notifGranted = await requestNotificationPermission();
      if (!notifGranted) {
        showToast({
          message: 'Notification permission is required so Lumen can show listening status.',
          variant: 'danger',
        });
        return;
      }
      setShowBgDisclosure(false);
      setBackgroundWakeWordEnabled(true);
      showToast({
        message: 'Background "Hey Luma" enabled — persistent notification active',
        variant: 'success',
      });
    } finally {
      setEnablingBg(false);
    }
  };

  const handleOpenBatterySettings = async () => {
    const opened = await openBatteryOptimizationSettings();
    if (!opened) {
      showToast({
        message: 'Open Android Settings → Apps → Lumen → Battery to allow unrestricted use.',
        variant: 'info',
      });
    }
  };

  const handleRequestEnableAutoOpen = () => {
    if (overlayAllowed) {
      setShowAutoOpenDisclosure(false);
      setAutoOpenEnabled(true);
      showToast({
        message: 'Auto-open on Hey Luma enabled',
        variant: 'success',
      });
      return;
    }
    setShowAutoOpenDisclosure(true);
  };

  const handleOpenOverlaySettings = async () => {
    const opened = await openOverlayPermissionSettings();
    if (opened) {
      setAutoOpenEnabled(true);
      setShowAutoOpenDisclosure(false);
      showToast({
        message: 'Enable "Display over other apps" for Lumen to activate automatically.',
        variant: 'info',
      });
    } else {
      showToast({
        message: 'Open Android Settings → Apps → Special app access → Display over other apps.',
        variant: 'info',
      });
    }
  };

  const handleDisableAutoOpen = () => {
    setShowAutoOpenDisclosure(false);
    setAutoOpenEnabled(false);
    showToast({
      message: 'Switched back to wake alert notification',
      variant: 'info',
    });
  };

  const hasIssue =
    wakeWordEnabled &&
    (wakeWordStatus === 'error' ||
      wakeWordStatus === 'permission_denied' ||
      wakeWordStatus === 'model_missing' ||
      wakeWordStatus === 'unavailable');

  return (
    <Card>
      <View style={styles.header}>
        <View style={[styles.aiDot, { backgroundColor: theme.colors.aiYellow }]}>
          <Sparkles color="#14302E" size={13} strokeWidth={2} />
        </View>
        <Text
          maxFontSizeMultiplier={2}
          style={[
            styles.title,
            { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold },
          ]}
        >
          Hey Luma Live Voice
        </Text>
      </View>

      <Text
        maxFontSizeMultiplier={2}
        style={[
          styles.subtitle,
          { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
        ]}
      >
        Wake-word detection runs locally on your device. No wake-word audio is uploaded to Gemini.
        Turn it off anytime — Talk to Luma always works.
      </Text>

      <View
        style={[
          styles.statusBox,
          {
            backgroundColor: hasIssue ? theme.colors.coralSoft : theme.colors.surfaceSecondary,
            borderColor: hasIssue ? theme.colors.coral : theme.colors.border,
          },
        ]}
      >
        <AudioLines
          color={hasIssue ? theme.colors.coral : theme.colors.primary}
          size={16}
          strokeWidth={1.75}
        />
        <Text
          maxFontSizeMultiplier={2}
          style={[
            styles.statusText,
            {
              color: hasIssue ? theme.colors.coral : theme.colors.textPrimary,
              fontFamily: theme.fontFamilies.uiMedium,
            },
          ]}
        >
          {wakeWordError && hasIssue
            ? wakeWordError
            : describeStatus(
                wakeWordStatus,
                wakeWordEnabled,
                backgroundWakeWordEnabled,
                backgroundServiceActive
              )}
        </Text>
      </View>

      <Text
        maxFontSizeMultiplier={2}
        style={[
          styles.sectionLabel,
          { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiMedium },
        ]}
      >
        Foreground wake word
      </Text>
      <View style={styles.chipRow}>
        <Chip
          label="Hey Luma On"
          onPress={() => handleToggle(true)}
          selected={wakeWordEnabled}
        />
        <Chip
          label="Off"
          onPress={() => handleToggle(false)}
          selected={!wakeWordEnabled}
        />
      </View>

      <Text
        maxFontSizeMultiplier={2}
        style={[
          styles.sectionLabel,
          { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiMedium },
        ]}
      >
        Background & lock-screen listening
      </Text>
      <View style={styles.chipRow}>
        <Chip
          label="Background On"
          onPress={handleRequestEnableBackground}
          selected={wakeWordEnabled && backgroundWakeWordEnabled}
        />
        <Chip
          label="Foreground Only"
          onPress={handleSelectBackgroundOff}
          selected={!backgroundWakeWordEnabled}
        />
      </View>

      {!bgServiceSupported ? (
        <Text
          maxFontSizeMultiplier={2}
          style={[
            styles.helperNote,
            { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
          ]}
        >
          This build supports foreground Hey Luma. Rebuild the Android dev APK to enable the
          background microphone service.
        </Text>
      ) : null}

      {showBgDisclosure ? (
        <View
          style={[
            styles.disclosureBox,
            {
              backgroundColor: theme.colors.surfaceSecondary,
              borderColor: theme.colors.primary,
            },
          ]}
        >
          <View style={styles.disclosureHeader}>
            <ShieldCheck color={theme.colors.primary} size={16} strokeWidth={1.9} />
            <Text
              maxFontSizeMultiplier={2}
              style={[
                styles.disclosureTitle,
                { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold },
              ]}
            >
              Background listening permissions
            </Text>
          </View>
          <Text
            maxFontSizeMultiplier={2}
            style={[
              styles.disclosureText,
              { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
            ]}
          >
            Lumen will keep a visible persistent notification with a Stop button while listening
            locally for &quot;Hey Luma&quot;. Requires Microphone and Notification permissions.
            When heard in the background or on the lock screen, Android requires tapping the wake
            alert (and unlocking, if locked) to open Luma. Uses extra battery while screen is off.
          </Text>
          <View style={styles.disclosureActions}>
            <View style={styles.flex}>
              <AppButton
                fullWidth
                label="Cancel"
                onPress={() => setShowBgDisclosure(false)}
                variant="secondary"
              />
            </View>
            <View style={styles.flex}>
              <AppButton
                fullWidth
                label="Enable"
                onPress={() => void handleConfirmEnableBackground()}
                state={enablingBg ? 'loading' : 'idle'}
                variant="primary"
              />
            </View>
          </View>
        </View>
      ) : null}

      {bgServiceSupported && backgroundWakeWordEnabled ? (
        <>
          <Text
            maxFontSizeMultiplier={2}
            style={[
              styles.sectionLabel,
              { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiMedium },
            ]}
          >
            Automatic voice screen opening
          </Text>
          <View style={styles.chipRow}>
            <Chip
              label="Auto-Open On"
              onPress={handleRequestEnableAutoOpen}
              selected={autoOpenEnabled}
            />
            <Chip
              label="Notification Only"
              onPress={handleDisableAutoOpen}
              selected={!autoOpenEnabled}
            />
          </View>

          {showAutoOpenDisclosure ? (
            <View
              style={[
                styles.disclosureBox,
                {
                  backgroundColor: theme.colors.surfaceSecondary,
                  borderColor: theme.colors.primary,
                },
              ]}
            >
              <View style={styles.disclosureHeader}>
                <ShieldCheck color={theme.colors.primary} size={16} strokeWidth={1.9} />
                <Text
                  maxFontSizeMultiplier={2}
                  style={[
                    styles.disclosureTitle,
                    { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold },
                  ]}
                >
                  Display over other apps required
                </Text>
              </View>
              <Text
                maxFontSizeMultiplier={2}
                style={[
                  styles.disclosureText,
                  { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
                ]}
              >
                Android blocks apps from jumping to the front from the background unless you allow
                &quot;Display over other apps&quot;. Lumen uses this only to open Luma Live when
                &quot;Hey Luma&quot; is heard — never to draw hidden overlays. On some phones
                (Xiaomi/Oppo/Vivo), you may also need &quot;Background pop-up windows&quot;.
              </Text>
              <View style={styles.disclosureActions}>
                <View style={styles.flex}>
                  <AppButton
                    fullWidth
                    label="Cancel"
                    onPress={() => setShowAutoOpenDisclosure(false)}
                    variant="secondary"
                  />
                </View>
                <View style={styles.flex}>
                  <AppButton
                    fullWidth
                    label="Open Settings"
                    onPress={() => void handleOpenOverlaySettings()}
                    variant="primary"
                  />
                </View>
              </View>
            </View>
          ) : null}

          {autoOpenEnabled ? (
            <>
              <View
                style={[
                  styles.batteryRow,
                  {
                    backgroundColor: overlayAllowed
                      ? theme.colors.surfaceSecondary
                      : theme.colors.coralSoft,
                    borderColor: overlayAllowed ? theme.colors.border : theme.colors.coral,
                  },
                ]}
              >
                <ShieldCheck
                  color={overlayAllowed ? theme.colors.primary : theme.colors.coral}
                  size={16}
                  strokeWidth={1.75}
                />
                <Text
                  maxFontSizeMultiplier={2}
                  style={[
                    styles.batteryText,
                    {
                      color: overlayAllowed ? theme.colors.textSecondary : theme.colors.coral,
                      fontFamily: theme.fontFamilies.uiRegular,
                    },
                  ]}
                >
                  {overlayAllowed
                    ? 'Special access: Granted (auto-open ready)'
                    : 'Special access missing — Lumen will fall back to a wake notification.'}
                </Text>
                {!overlayAllowed ? (
                  <AppButton
                    label="Grant"
                    onPress={() => void handleOpenOverlaySettings()}
                    variant="secondary"
                  />
                ) : null}
              </View>

              <Text
                maxFontSizeMultiplier={2}
                style={[
                  styles.sectionLabel,
                  { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiMedium },
                ]}
              >
                Locked screen behavior
              </Text>
              <View style={styles.chipRow}>
                <Chip
                  label="Wake & Prompt Unlock"
                  onPress={() => setWakeScreenOnLockEnabled(true)}
                  selected={wakeScreenOnLockEnabled}
                />
                <Chip
                  label="Notification on Lock"
                  onPress={() => setWakeScreenOnLockEnabled(false)}
                  selected={!wakeScreenOnLockEnabled}
                />
              </View>
              <Text
                maxFontSizeMultiplier={2}
                style={[
                  styles.helperNote,
                  { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
                ]}
              >
                When locked, Lumen wakes the screen to a blank unlock prompt (never exposing
                finances) and opens Gemini Live right after you unlock.
              </Text>
            </>
          ) : null}

          <View
            style={[
              styles.batteryRow,
              {
                backgroundColor: theme.colors.surfaceSecondary,
                borderColor: theme.colors.border,
              },
            ]}
          >
            <BatteryCharging color={theme.colors.primary} size={16} strokeWidth={1.75} />
            <Text
              maxFontSizeMultiplier={2}
              style={[
                styles.batteryText,
                { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
              ]}
            >
              {ignoringBattery
                ? 'Battery: Unrestricted (best screen-off reliability)'
                : 'Battery: Optimized — Android Doze may pause screen-off listening.'}
            </Text>
            <AppButton
              label="Settings"
              onPress={() => void handleOpenBatterySettings()}
              variant="secondary"
            />
          </View>
        </>
      ) : null}

      <Text
        maxFontSizeMultiplier={2}
        style={[
          styles.sectionLabel,
          { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiMedium },
        ]}
      >
        Gemini Live model
      </Text>
      <View style={styles.chipRow}>
        {GEMINI_LIVE_MODEL_OPTIONS.map((opt) => (
          <Chip
            key={opt.id}
            label={opt.label}
            onPress={() => setLiveModel(opt.id)}
            selected={liveModel === opt.id}
          />
        ))}
      </View>

      <Text
        maxFontSizeMultiplier={2}
        style={[
          styles.sectionLabel,
          { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiMedium },
        ]}
      >
        Luma voice
      </Text>
      <View style={styles.chipRow}>
        {GEMINI_LIVE_VOICE_OPTIONS.map((name) => (
          <Chip
            key={name}
            label={name}
            onPress={() => setVoiceName(name)}
            selected={voiceName === name}
          />
        ))}
      </View>

      <AppButton
        accessibilityLabel="Open full-screen Luma Live voice conversation"
        fullWidth
        icon={<Mic color={theme.colors.onPrimary} size={16} strokeWidth={1.75} />}
        label="Talk to Luma now"
        onPress={() => router.push('/luma-voice' as Href)}
        variant="primary"
      />
    </Card>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
  aiDot: { width: 24, height: 24, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 16, flexShrink: 1 },
  subtitle: { fontSize: 13, lineHeight: 19, marginBottom: 12 },
  statusBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginBottom: 12,
  },
  statusText: { flex: 1, fontSize: 12, lineHeight: 17 },
  sectionLabel: { fontSize: 12, marginBottom: 6 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  helperNote: { fontSize: 12, lineHeight: 17, marginTop: -4, marginBottom: 12 },
  disclosureBox: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 8,
    marginBottom: 12,
  },
  disclosureHeader: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  disclosureTitle: { fontSize: 13 },
  disclosureText: { fontSize: 12, lineHeight: 17 },
  disclosureActions: { flexDirection: 'row', gap: 8, marginTop: 4 },
  batteryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginBottom: 12,
  },
  batteryText: { flex: 1, fontSize: 12, lineHeight: 16 },
  flex: { flex: 1, minWidth: 0 },
});
