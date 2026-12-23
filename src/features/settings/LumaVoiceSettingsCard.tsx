import { useRouter, type Href } from 'expo-router';
import { AudioLines, Mic, Sparkles } from 'lucide-react-native';
import { StyleSheet, Text, View } from 'react-native';

import { AppButton, Card, Chip } from '@/components';
import {
  GEMINI_LIVE_MODEL_OPTIONS,
  GEMINI_LIVE_VOICE_OPTIONS,
  useLumaVoiceSettingsStore,
} from '@/features/luma-voice/lumaVoiceSettingsStore';
import type { WakeWordEngineStatus } from '@/features/luma-voice/wakeWordTypes';
import { showToast } from '@/lib/toastStore';
import { useTheme } from '@/theme';

function describeStatus(status: WakeWordEngineStatus, enabled: boolean): string {
  if (!enabled) {
    return 'Off · tap Talk to Luma anytime';
  }
  switch (status) {
    case 'listening':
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
      return 'Paused (resumes while Lumen is open)';
  }
}

export function LumaVoiceSettingsCard() {
  const { theme } = useTheme();
  const router = useRouter();
  const wakeWordEnabled = useLumaVoiceSettingsStore((s) => s.wakeWordEnabled);
  const wakeWordStatus = useLumaVoiceSettingsStore((s) => s.wakeWordStatus);
  const wakeWordError = useLumaVoiceSettingsStore((s) => s.wakeWordError);
  const liveModel = useLumaVoiceSettingsStore((s) => s.liveModel);
  const voiceName = useLumaVoiceSettingsStore((s) => s.voiceName);
  const setWakeWordEnabled = useLumaVoiceSettingsStore((s) => s.setWakeWordEnabled);
  const setLiveModel = useLumaVoiceSettingsStore((s) => s.setLiveModel);
  const setVoiceName = useLumaVoiceSettingsStore((s) => s.setVoiceName);

  const handleToggle = (next: boolean) => {
    setWakeWordEnabled(next);
    showToast({
      message: next
        ? 'Hey Luma foreground listening enabled'
        : 'Hey Luma wake-word turned off',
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
        Wake-word detection runs locally on your device while Lumen is open. No wake-word audio is
        uploaded to Gemini. Turn it off anytime — Talk to Luma always works.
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
            : describeStatus(wakeWordStatus, wakeWordEnabled)}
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
});
