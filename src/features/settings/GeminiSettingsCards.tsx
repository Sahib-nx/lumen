import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import {
  Eye,
  EyeOff,
  KeyRound,
  ShieldCheck,
  Sliders,
  Sparkles,
  Trash2,
} from 'lucide-react-native';

import { AppButton, Card, Chip, PressableScale, TextField } from '@/components';
import {
  DEFAULT_GEMINI_MODEL,
  GEMINI_KEY_SLOTS,
  GEMINI_MODEL_OPTIONS,
  GEMINI_PROJECT_QUOTA_NOTE,
  getGeminiApiKeyForSlot,
  getSelectedGeminiModel,
  hydrateGeminiKeyStatus,
  removeGeminiApiKeySlot,
  resetSelectedGeminiModel,
  saveGeminiApiKeySlot,
  setSelectedGeminiModel,
  testGeminiApiKeySlot,
  useGeminiKeyStore,
  type GeminiKeySlot,
  type GeminiKeySlotStatus,
} from '@/lib/ai';
import { hapticError, hapticSelection, hapticSuccess } from '@/lib/haptics';
import { showToast } from '@/lib/toastStore';
import { useTheme } from '@/theme';

function getSlotLabel(slot: GeminiKeySlot): string {
  return slot === 1 ? 'Key 1 (Primary)' : `Key ${slot} (Backup)`;
}

function getStatusMeta(
  status: GeminiKeySlotStatus,
  colors: {
    textMuted: string;
    primary: string;
    coral: string;
    accent: string;
  }
): { label: string; color: string } {
  switch (status) {
    case 'testing':
      return { label: 'Testing', color: colors.accent };
    case 'available':
      return { label: 'Available', color: colors.primary };
    case 'quota_exhausted':
      return { label: 'Quota exhausted', color: colors.coral };
    case 'invalid':
      return { label: 'Invalid key', color: colors.coral };
    default:
      return { label: 'Not configured', color: colors.textMuted };
  }
}

function KeySlotRow({ slot }: { slot: GeminiKeySlot }) {
  const { theme } = useTheme();
  const slotState = useGeminiKeyStore((state) => state.slots[slot]);
  const [editing, setEditing] = useState(false);
  const [inputValue, setInputValue] = useState('');
  const [revealInput, setRevealInput] = useState(false);
  const [revealedSavedKey, setRevealedSavedKey] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  const statusMeta = getStatusMeta(slotState.status, {
    textMuted: theme.colors.textMuted,
    primary: theme.colors.primary,
    coral: theme.colors.coral,
    accent: theme.colors.accent,
  });

  // Auto-hide temporarily revealed saved key after 10 seconds.
  useEffect(() => {
    if (!revealedSavedKey) {
      return undefined;
    }
    const timer = setTimeout(() => {
      setRevealedSavedKey(null);
    }, 10_000);
    return () => clearTimeout(timer);
  }, [revealedSavedKey]);

  const handleToggleRevealSaved = useCallback(async () => {
    void hapticSelection();
    if (revealedSavedKey) {
      setRevealedSavedKey(null);
      return;
    }
    const raw = await getGeminiApiKeyForSlot(slot);
    if (raw) {
      setRevealedSavedKey(raw);
    }
  }, [revealedSavedKey, slot]);

  const handleSave = useCallback(async () => {
    setSaving(true);
    try {
      const masked = await saveGeminiApiKeySlot(slot, inputValue);
      setInputValue('');
      setRevealInput(false);
      setRevealedSavedKey(null);
      setEditing(false);
      void hapticSuccess();
      showToast({ message: `Saved ${getSlotLabel(slot)} (${masked})`, variant: 'success' });
    } catch (error: unknown) {
      void hapticError();
      showToast({
        message: error instanceof Error ? error.message : 'Could not save key.',
        variant: 'danger',
      });
    } finally {
      setSaving(false);
    }
  }, [inputValue, slot]);

  const handleTest = useCallback(async () => {
    setTesting(true);
    try {
      await testGeminiApiKeySlot(slot);
      void hapticSuccess();
      showToast({
        message: `${getSlotLabel(slot)} verified on ${getSelectedGeminiModel()}`,
        variant: 'success',
      });
    } catch (error: unknown) {
      void hapticError();
      showToast({
        message: error instanceof Error ? error.message : 'Key test failed.',
        variant: 'warning',
      });
    } finally {
      setTesting(false);
    }
  }, [slot]);

  const handleClear = useCallback(async () => {
    await removeGeminiApiKeySlot(slot);
    setRevealedSavedKey(null);
    setInputValue('');
    setEditing(false);
    void hapticSuccess();
    showToast({ message: `Cleared ${getSlotLabel(slot)}`, variant: 'info' });
  }, [slot]);

  return (
    <View
      style={[
        styles.slotBox,
        {
          backgroundColor: theme.colors.surfaceSecondary,
          borderColor:
            slotState.status === 'invalid' || slotState.status === 'quota_exhausted'
              ? theme.colors.coral
              : theme.colors.border,
        },
      ]}
    >
      <View style={styles.slotHeader}>
        <Text
          maxFontSizeMultiplier={2}
          style={[
            styles.slotTitle,
            { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold },
          ]}
        >
          {getSlotLabel(slot)}
        </Text>
        <Text
          maxFontSizeMultiplier={2}
          style={[
            styles.slotStatus,
            { color: statusMeta.color, fontFamily: theme.fontFamilies.uiMedium },
          ]}
        >
          {statusMeta.label}
        </Text>
      </View>

      {slotState.configured ? (
        <View style={styles.maskedRow}>
          <Text
            maxFontSizeMultiplier={2}
            numberOfLines={1}
            style={[
              styles.maskedText,
              { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiMedium },
            ]}
          >
            {revealedSavedKey ?? slotState.maskedKey ?? '••••'}
          </Text>
          <PressableScale
            accessibilityLabel={
              revealedSavedKey
                ? `Hide ${getSlotLabel(slot)}`
                : `Temporarily reveal ${getSlotLabel(slot)}`
            }
            onPress={() => void handleToggleRevealSaved()}
            style={styles.eyeBtn}
          >
            {revealedSavedKey ? (
              <EyeOff color={theme.colors.textSecondary} size={16} strokeWidth={1.75} />
            ) : (
              <Eye color={theme.colors.textSecondary} size={16} strokeWidth={1.75} />
            )}
          </PressableScale>
        </View>
      ) : null}

      {editing ? (
        <View style={styles.editStack}>
          <View style={styles.inputRow}>
            <View style={styles.flex}>
              <TextField
                autoCapitalize="none"
                autoCorrect={false}
                label="Gemini API key"
                onChangeText={setInputValue}
                secureTextEntry={!revealInput}
                value={inputValue}
              />
            </View>
            <PressableScale
              accessibilityLabel={revealInput ? 'Hide typed key' : 'Show typed key'}
              onPress={() => setRevealInput((prev) => !prev)}
              style={styles.eyeBtn}
            >
              {revealInput ? (
                <EyeOff color={theme.colors.textSecondary} size={18} strokeWidth={1.75} />
              ) : (
                <Eye color={theme.colors.textSecondary} size={18} strokeWidth={1.75} />
              )}
            </PressableScale>
          </View>
          <View style={styles.actionRow}>
            <View style={styles.flex}>
              <AppButton
                fullWidth
                label="Cancel"
                onPress={() => {
                  setEditing(false);
                  setInputValue('');
                  setRevealInput(false);
                }}
                variant="ghost"
              />
            </View>
            <View style={styles.flex}>
              <AppButton
                fullWidth
                label="Save Key"
                onPress={() => void handleSave()}
                state={saving ? 'loading' : 'idle'}
                variant="primary"
              />
            </View>
          </View>
        </View>
      ) : (
        <View style={styles.actionRow}>
          <AppButton
            label={slotState.configured ? 'Replace' : 'Add Key'}
            onPress={() => {
              setRevealedSavedKey(null);
              setEditing(true);
            }}
            variant="secondary"
          />
          {slotState.configured ? (
            <>
              <AppButton
                icon={<ShieldCheck color={theme.colors.textPrimary} size={14} strokeWidth={1.75} />}
                label="Test"
                onPress={() => void handleTest()}
                state={testing || slotState.status === 'testing' ? 'loading' : 'idle'}
                variant="secondary"
              />
              <AppButton
                icon={<Trash2 color="#FFFFFF" size={14} strokeWidth={1.75} />}
                label="Clear"
                onPress={() => void handleClear()}
                variant="danger"
              />
            </>
          ) : null}
        </View>
      )}
    </View>
  );
}

export function GeminiSettingsCards() {
  const { theme } = useTheme();
  const router = useRouter();
  const hasKey = useGeminiKeyStore((state) => state.hasKey);
  const [modelInput, setModelInput] = useState(() => getSelectedGeminiModel());

  useEffect(() => {
    void hydrateGeminiKeyStatus();
  }, []);

  const handleSelectModel = useCallback((modelId: string) => {
    const saved = setSelectedGeminiModel(modelId);
    setModelInput(saved);
    showToast({ message: `Gemini model set to ${saved}`, variant: 'success' });
  }, []);

  const handleResetModel = useCallback(() => {
    resetSelectedGeminiModel();
    setModelInput(DEFAULT_GEMINI_MODEL);
    showToast({ message: `Reset to ${DEFAULT_GEMINI_MODEL}`, variant: 'info' });
  }, []);

  return (
    <View style={styles.stack}>
      <Card variant={hasKey ? 'default' : 'ai'}>
        <View style={styles.cardHeader}>
          <View style={[styles.aiDot, { backgroundColor: theme.colors.aiYellow }]}>
            <Sparkles size={13} color="#14302E" strokeWidth={2} />
          </View>
          <Text
            style={[
              styles.cardTitle,
              { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold },
            ]}
          >
            Gemini Keys (BYOK)
          </Text>
        </View>
        <Text
          style={[
            styles.cardSub,
            { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
          ]}
        >
          Configure up to four encrypted SecureStore keys. Key 1 is used first; backups are tried
          in order only on genuine quota limits.
        </Text>
        <Text
          maxFontSizeMultiplier={2}
          style={[
            styles.quotaNote,
            { color: theme.colors.textMuted, fontFamily: theme.fontFamilies.uiRegular },
          ]}
        >
          {GEMINI_PROJECT_QUOTA_NOTE}
        </Text>

        <View style={styles.slotList}>
          {GEMINI_KEY_SLOTS.map((slot) => (
            <KeySlotRow key={slot} slot={slot} />
          ))}
        </View>

        <AppButton
          fullWidth
          icon={
            <KeyRound
              size={16}
              color={hasKey ? theme.colors.textPrimary : theme.colors.onPrimary}
              strokeWidth={1.75}
            />
          }
          label="Setup Guide (Key 1)"
          onPress={() => router.push('/connect-gemini')}
          variant={hasKey ? 'secondary' : 'primary'}
        />
      </Card>

      <Card>
        <View style={styles.cardHeader}>
          <Sliders size={18} color={theme.colors.primary} strokeWidth={1.75} />
          <Text
            style={[
              styles.cardTitle,
              { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold },
            ]}
          >
            Advanced · AI Model
          </Text>
        </View>
        <Text
          style={[
            styles.cardSub,
            { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
          ]}
        >
          Choose a preset or enter any Gemini model ID.
        </Text>
        <View style={styles.chipRow}>
          {GEMINI_MODEL_OPTIONS.map((opt) => (
            <Chip
              key={opt.id}
              label={opt.label}
              onPress={() => handleSelectModel(opt.id)}
              selected={modelInput === opt.id}
            />
          ))}
        </View>
        <View style={styles.modelInputRow}>
          <View style={styles.flex}>
            <TextField label="Model ID" onChangeText={setModelInput} value={modelInput} />
          </View>
          <AppButton label="Apply" onPress={() => handleSelectModel(modelInput)} variant="secondary" />
        </View>
        {modelInput !== DEFAULT_GEMINI_MODEL ? (
          <AppButton label="Reset to Default" onPress={handleResetModel} variant="ghost" />
        ) : null}
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 16 },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
  aiDot: { width: 24, height: 24, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  cardTitle: { fontSize: 16 },
  cardSub: { fontSize: 14, lineHeight: 20, marginBottom: 8 },
  quotaNote: { fontSize: 12, lineHeight: 17, marginBottom: 14 },
  slotList: { gap: 10, marginBottom: 14 },
  slotBox: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 8,
  },
  slotHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  slotTitle: { fontSize: 13.5 },
  slotStatus: { fontSize: 12 },
  maskedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  maskedText: { flex: 1, fontSize: 12.5 },
  eyeBtn: { padding: 6 },
  editStack: { gap: 8 },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  modelInputRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  flex: { flex: 1, minWidth: 0 },
});
