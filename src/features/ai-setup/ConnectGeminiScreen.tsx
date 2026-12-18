import { useCallback, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { useRouter } from 'expo-router';
import { AlertCircle, ArrowLeft, CheckCircle2, ClipboardPaste, Eye, EyeOff, KeyRound, Sparkles, Trash2 } from 'lucide-react-native';

import {
  AppButton,
  type AppButtonState,
  Card,
  ErrorBoundary,
  GlassHeader,
  OfflinePill,
  PressableScale,
  TextField,
} from '@/components';
import { useBreakpoint } from '@/hooks/useBreakpoint';
import {
  removeGeminiApiKey,
  saveGeminiApiKey,
  testGeminiApiKey,
  useGeminiKeyStore,
} from '@/lib/ai';
import { hapticError, hapticSelection, hapticSuccess } from '@/lib/haptics';
import { showToast } from '@/lib/toastStore';
import { useTheme } from '@/theme';

import { GeminiPrivacyNoticeCard } from './GeminiPrivacyNoticeCard';
import { GeminiSetupSteps } from './GeminiSetupSteps';

function ConnectGeminiContent() {
  const { theme } = useTheme();
  const { isTablet } = useBreakpoint();
  const router = useRouter();
  const hasKey = useGeminiKeyStore((state) => state.hasKey);
  const maskedKey = useGeminiKeyStore((state) => state.maskedKey);
  const privacyAck = useGeminiKeyStore((state) => state.privacyAck);

  const [keyInput, setKeyInput] = useState('');
  const [revealKey, setRevealKey] = useState(false);
  const [testState, setTestState] = useState<AppButtonState>('idle');
  const [testFeedback, setTestFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [saveState, setSaveState] = useState<AppButtonState>('idle');
  const [saveError, setSaveError] = useState<string | undefined>(undefined);

  const handlePaste = useCallback(async () => {
    void hapticSelection();
    const clip = (await Clipboard.getStringAsync()).trim();
    if (!clip) {
      showToast({ message: 'Clipboard is empty — copy your key from Google AI Studio first.', variant: 'info' });
      return;
    }
    setKeyInput(clip);
    setTestFeedback(null);
    setSaveError(undefined);
    showToast({ message: 'Pasted key into secure field', variant: 'success' });
  }, []);

  const handleTest = useCallback(async () => {
    if (!privacyAck) {
      void hapticError();
      setTestFeedback({ ok: false, text: 'Tap "I understand" on the privacy notice first.' });
      setTestState('error');
      return;
    }
    const trimmed = keyInput.trim();
    if (!trimmed) {
      void hapticError();
      setTestFeedback({ ok: false, text: 'Paste a Gemini API key first to test it.' });
      setTestState('error');
      return;
    }
    setTestState('loading');
    setTestFeedback(null);
    try {
      await testGeminiApiKey(trimmed);
      setTestState('success');
      setTestFeedback({
        ok: true,
        text: 'Key verified with Luma AI! Tap Save below to store it encrypted on this device.',
      });
    } catch (error: unknown) {
      setTestState('error');
      setTestFeedback({
        ok: false,
        text: error instanceof Error ? error.message : 'Key test failed. Verify your key and connection.',
      });
    }
  }, [keyInput, privacyAck]);

  const handleSave = useCallback(async () => {
    if (!privacyAck) {
      void hapticError();
      setSaveError('Tap "I understand" on the privacy notice first.');
      setSaveState('error');
      return;
    }
    setSaveError(undefined);
    setSaveState('loading');
    try {
      const masked = await saveGeminiApiKey(keyInput);
      setSaveState('success');
      setKeyInput('');
      showToast({ message: `Saved encrypted key (${masked})`, variant: 'success' });
      setTimeout(() => {
        if (router.canGoBack()) {
          router.back();
        }
      }, 650);
    } catch (error: unknown) {
      setSaveError(error instanceof Error ? error.message : 'Could not save key.');
      setSaveState('error');
    }
  }, [keyInput, privacyAck, router]);

  const handleRemove = useCallback(async () => {
    await removeGeminiApiKey();
    void hapticSuccess();
    setKeyInput('');
    setTestFeedback(null);
    showToast({ message: 'Gemini key deleted from this device', variant: 'info' });
  }, []);

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'android' ? 'padding' : undefined}
      style={[styles.flex, { backgroundColor: theme.colors.bg }]}
    >
      <GlassHeader
        leftAction={
          <PressableScale accessibilityLabel="Go back" onPress={() => router.back()} style={styles.backBtn}>
            <ArrowLeft size={20} color={theme.colors.textPrimary} strokeWidth={1.75} />
          </PressableScale>
        }
        subtitle="Bring your own free Google AI Studio key"
        title="Connect Gemini"
      />
      <OfflinePill />

      <ScrollView
        contentContainerStyle={[styles.scrollContent, isTablet ? styles.tabletScroll : undefined]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Card variant="ai">
          <View style={styles.aiHeader}>
            <View style={[styles.aiDot, { backgroundColor: theme.colors.aiYellow }]}>
              <Sparkles size={13} color="#14302E" strokeWidth={2} />
            </View>
            <Text style={[styles.aiTitle, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiBold }]}>
              {hasKey ? `Connected (${maskedKey ?? '••••'})` : 'Luma AI is optional'}
            </Text>
          </View>
          <Text style={[styles.aiCopy, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular }]}>
            {hasKey
              ? 'Your encrypted key powers Magic Log, Voice Log, Receipt Scan, and Luma Coach. You can replace or delete it anytime.'
              : 'Manual expense tracking, budgets, and offline insights always work with no key. Connect your free Gemini key to unlock Luma AI.'}
          </Text>
        </Card>

        <GeminiPrivacyNoticeCard />

        <GeminiSetupSteps />

        <Card>
          <View style={styles.keyHeaderRow}>
            <View style={styles.keyHeaderTitle}>
              <KeyRound size={17} color={theme.colors.primary} strokeWidth={1.75} />
              <Text style={[styles.fieldTitle, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiBold }]}>
                {hasKey ? 'Replace Gemini Key' : 'Paste Your Gemini Key'}
              </Text>
            </View>
            <PressableScale accessibilityLabel="Paste from clipboard" onPress={() => void handlePaste()} style={[styles.pasteBtn, { backgroundColor: theme.colors.surfaceSecondary, borderColor: theme.colors.border }]}>
              <ClipboardPaste size={15} color={theme.colors.primary} strokeWidth={1.75} />
              <Text style={{ color: theme.colors.primary, fontFamily: theme.fontFamilies.uiSemiBold, fontSize: 13 }}>
                Paste
              </Text>
            </PressableScale>
          </View>

          <TextField
            autoCapitalize="none"
            autoCorrect={false}
            label="Gemini API key"
            onChangeText={(txt) => {
              setKeyInput(txt);
              setTestFeedback(null);
              setSaveError(undefined);
            }}
            rightSlot={
              <PressableScale accessibilityLabel={revealKey ? 'Hide key' : 'Show key'} onPress={() => setRevealKey((v) => !v)} style={styles.eyeBtn}>
                {revealKey ? <EyeOff size={18} color={theme.colors.textSecondary} strokeWidth={1.75} /> : <Eye size={18} color={theme.colors.textSecondary} strokeWidth={1.75} />}
              </PressableScale>
            }
            secureTextEntry={!revealKey}
            value={keyInput}
          />

          {testFeedback ? (
            <View style={[styles.feedbackBox, { backgroundColor: testFeedback.ok ? theme.colors.primarySoft : theme.colors.coralSoft, borderColor: testFeedback.ok ? theme.colors.primary : theme.colors.coral }]}>
              {testFeedback.ok ? (
                <CheckCircle2 size={16} color={theme.colors.primary} strokeWidth={1.75} />
              ) : (
                <AlertCircle size={16} color={theme.colors.coral} strokeWidth={1.75} />
              )}
              <Text style={{ flex: 1, fontSize: 13, color: testFeedback.ok ? theme.colors.primary : theme.colors.coral, fontFamily: theme.fontFamilies.uiMedium }}>
                {testFeedback.text}
              </Text>
            </View>
          ) : null}

          <View style={styles.btnRow}>
            <View style={styles.halfBtn}>
              <AppButton fullWidth label="Test key" onPress={handleTest} onResetState={() => setTestState('idle')} state={testState} successLabel="Valid" variant="secondary" />
            </View>
            <View style={styles.halfBtn}>
              <AppButton errorMessage={saveError} fullWidth label="Save" onPress={handleSave} onResetState={() => setSaveState('idle')} state={saveState} successLabel="Saved" variant="primary" />
            </View>
          </View>

          {hasKey ? (
            <View style={styles.removeWrap}>
              <AppButton
                fullWidth
                icon={<Trash2 size={16} color="#FFFFFF" strokeWidth={1.75} />}
                label="Remove Saved Key"
                onPress={handleRemove}
                variant="danger"
              />
            </View>
          ) : null}
        </Card>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

export default function ConnectGeminiScreen() {
  return (
    <ErrorBoundary routeName="ConnectGemini">
      <ConnectGeminiContent />
    </ErrorBoundary>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  backBtn: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  scrollContent: { padding: 16, gap: 14, paddingBottom: 48 },
  tabletScroll: { maxWidth: 720, width: '100%', alignSelf: 'center', paddingHorizontal: 28 },
  aiHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
  aiDot: { width: 24, height: 24, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  aiTitle: { fontSize: 16 },
  aiCopy: { fontSize: 13, lineHeight: 19 },
  keyHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 12, flexWrap: 'wrap' },
  keyHeaderTitle: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1, minWidth: 0 },
  fieldTitle: { fontSize: 16, flexShrink: 1 },
  pasteBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1 },
  eyeBtn: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  feedbackBox: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: 12, padding: 12, marginTop: 12 },
  btnRow: { flexDirection: 'row', gap: 10, marginTop: 14 },
  halfBtn: { flex: 1, minWidth: 0 },
  removeWrap: { marginTop: 12 },
});
