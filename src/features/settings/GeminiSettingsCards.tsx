import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { KeyRound, ShieldCheck, Sliders, Sparkles, Trash2 } from 'lucide-react-native';

import { AppButton, type AppButtonState, Card, Chip, TextField } from '@/components';
import {
  DEFAULT_GEMINI_MODEL,
  GEMINI_MODEL_OPTIONS,
  getSelectedGeminiModel,
  removeGeminiApiKey,
  resetSelectedGeminiModel,
  setSelectedGeminiModel,
  testSavedGeminiKey,
  useGeminiKeyStore,
} from '@/lib/ai';
import { hapticError, hapticSuccess } from '@/lib/haptics';
import { showToast } from '@/lib/toastStore';
import { useTheme } from '@/theme';

export function GeminiSettingsCards() {
  const { theme } = useTheme();
  const router = useRouter();
  const hasKey = useGeminiKeyStore((state) => state.hasKey);
  const maskedKey = useGeminiKeyStore((state) => state.maskedKey);
  const [modelInput, setModelInput] = useState(() => getSelectedGeminiModel());
  const [verifyState, setVerifyState] = useState<AppButtonState>('idle');
  const [verifyError, setVerifyError] = useState<string | undefined>(undefined);

  const handleVerifySaved = useCallback(async () => {
    setVerifyState('loading');
    setVerifyError(undefined);
    try {
      await testSavedGeminiKey();
      setVerifyState('success');
      void hapticSuccess();
      showToast({ message: `Saved key verified on ${getSelectedGeminiModel()}`, variant: 'success' });
    } catch (error: unknown) {
      setVerifyState('error');
      void hapticError();
      const msg = error instanceof Error ? error.message : 'Saved key verification failed.';
      setVerifyError(msg);
      showToast({ message: msg, variant: 'warning' });
    }
  }, []);

  const handleRemoveKey = useCallback(async () => {
    await removeGeminiApiKey();
    void hapticSuccess();
    showToast({ message: 'Gemini key deleted from this device', variant: 'info' });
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
          <Text style={[styles.cardTitle, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold }]}>
            Gemini Key (BYOK)
          </Text>
        </View>
        <Text style={[styles.cardSub, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular }]}>
          {hasKey
            ? `Connected on device (${maskedKey ?? '••••'}). Stored encrypted in SecureStore.`
            : 'No key connected. Add your free Google AI Studio key for Magic Log, Voice, Scan, and Coach.'}
        </Text>
        <View style={styles.btnStack}>
          <AppButton
            fullWidth
            icon={<KeyRound size={16} color={hasKey ? theme.colors.textPrimary : theme.colors.onPrimary} strokeWidth={1.75} />}
            label={hasKey ? 'Replace Gemini Key' : 'Connect Gemini Key'}
            onPress={() => router.push('/connect-gemini')}
            variant={hasKey ? 'secondary' : 'primary'}
          />
          {hasKey ? (
            <>
              <AppButton
                errorMessage={verifyError}
                fullWidth
                icon={<ShieldCheck size={16} color={theme.colors.textPrimary} strokeWidth={1.75} />}
                label="Verify Saved Key"
                onPress={() => void handleVerifySaved()}
                onResetState={() => setVerifyState('idle')}
                state={verifyState}
                successLabel="Verified"
                variant="secondary"
              />
              <AppButton
                fullWidth
                icon={<Trash2 size={16} color="#FFFFFF" strokeWidth={1.75} />}
                label="Remove Key"
                onPress={handleRemoveKey}
                variant="danger"
              />
            </>
          ) : null}
        </View>
      </Card>

      <Card>
        <View style={styles.cardHeader}>
          <Sliders size={18} color={theme.colors.primary} strokeWidth={1.75} />
          <Text style={[styles.cardTitle, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold }]}>
            Advanced · AI Model
          </Text>
        </View>
        <Text style={[styles.cardSub, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular }]}>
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
  cardSub: { fontSize: 14, lineHeight: 20, marginBottom: 14 },
  btnStack: { gap: 10 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  modelInputRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  flex: { flex: 1 },
});
