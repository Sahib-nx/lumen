import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { FlashList, type FlashListRef } from '@shopify/flash-list';
import { useRouter } from 'expo-router';
import { ArrowUp, Sparkles, Trash2 } from 'lucide-react-native';

import {
  Card,
  Chip,
  ErrorBoundary,
  GlassHeader,
  OfflinePill,
  PressableScale,
} from '@/components';
import { ConnectGeminiPrompt } from '@/features/ai-setup/ConnectGeminiPrompt';
import { GeminiPrivacyNoticeCard } from '@/features/ai-setup/GeminiPrivacyNoticeCard';
import { useBudgets } from '@/features/budgets/api';
import { useCategories } from '@/features/categories/api';
import { useProfile } from '@/features/profile/api';
import { useBreakpoint } from '@/hooks/useBreakpoint';
import { mapToAiServiceError, useGeminiKeyStore } from '@/lib/ai';
import { hapticError, hapticSelection, hapticSuccess } from '@/lib/haptics';
import { showToast } from '@/lib/toastStore';
import { getMonthKey } from '@/lib/utils/date';
import { useTheme } from '@/theme';

import { COACH_SUGGESTED_PROMPTS, streamCoachReply } from './coachApi';
import { loadCompactCoachContext } from './coachContext';
import { CoachMessageRow } from './CoachMessageRow';
import { useCoachStore, type CoachMessage } from './coachStore';

function CoachScreenContent() {
  const { theme } = useTheme();
  const router = useRouter();
  const { isTablet } = useBreakpoint();
  const hasKey = useGeminiKeyStore((state) => state.hasKey);
  const privacyAck = useGeminiKeyStore((state) => state.privacyAck);
  const currentMonth = useMemo(() => getMonthKey(), []);
  const { profile } = useProfile();
  const { categories } = useCategories();
  const { budgets } = useBudgets(currentMonth);

  const messages = useCoachStore((state) => state.messages);
  const appendMessage = useCoachStore((state) => state.appendMessage);
  const updateMessage = useCoachStore((state) => state.updateMessage);
  const clearHistory = useCoachStore((state) => state.clearHistory);

  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const listRef = useRef<FlashListRef<CoachMessage> | null>(null);

  const askCoach = useCallback(
    async (question: string) => {
      const trimmed = question.trim();
      if (!trimmed || sending) return;

      void hapticSelection();
      setDraft('');
      setSending(true);

      const priorHistory = useCoachStore.getState().messages;
      const userId = `u_${Date.now()}`;
      const coachId = `c_${Date.now() + 1}`;
      const nowIso = new Date().toISOString();

      appendMessage({ id: userId, role: 'user', text: trimmed, createdAtIso: nowIso });
      appendMessage({ id: coachId, role: 'coach', text: '', createdAtIso: nowIso, streaming: true });
      setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 80);

      try {
        const context = await loadCompactCoachContext(profile, categories, budgets);
        const finalReply = await streamCoachReply({
          userQuestion: trimmed,
          recentMessages: priorHistory,
          context,
          onChunk: (partial) => updateMessage(coachId, { text: partial, streaming: true }, false),
        });
        updateMessage(coachId, { text: finalReply, streaming: false }, true);
        setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 120);
        void hapticSuccess();
      } catch (error: unknown) {
        void hapticError();
        updateMessage(coachId, { text: '', streaming: false, errorMessage: mapToAiServiceError(error).message }, true);
      } finally {
        setSending(false);
      }
    },
    [appendMessage, budgets, categories, profile, sending, updateMessage]
  );

  useEffect(() => {
    if (messages.length > 0) {
      const timer = setTimeout(() => {
        listRef.current?.scrollToEnd({ animated: true });
      }, 100);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [messages]);

  const handleRetry = useCallback(
    (failedCoachId: string) => {
      const list = useCoachStore.getState().messages;
      const idx = list.findIndex((m) => m.id === failedCoachId);
      const prevUser = idx > 0 ? list.slice(0, idx).reverse().find((m) => m.role === 'user') : undefined;
      if (prevUser) void askCoach(prevUser.text);
    },
    [askCoach]
  );

  const handleClear = useCallback(() => {
    void hapticSelection();
    clearHistory();
    showToast({ message: 'Cleared coach chat history', variant: 'info' });
  }, [clearHistory]);

  const renderItem = useCallback(
    ({ item }: { item: CoachMessage }) => <CoachMessageRow message={item} onRetry={handleRetry} />,
    [handleRetry]
  );

  const keyExtractor = useCallback((item: CoachMessage) => item.id, []);

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'android' ? 'padding' : undefined}
      style={[styles.flex, { backgroundColor: theme.colors.bg }]}
    >
      <GlassHeader
        rightAction={
          messages.length > 0 ? (
            <PressableScale accessibilityLabel="Clear chat history" onPress={handleClear} style={styles.clearBtn}>
              <Trash2 size={18} color={theme.colors.textSecondary} strokeWidth={1.75} />
            </PressableScale>
          ) : undefined
        }
        subtitle="Grounded in your monthly numbers"
        title="Coach"
      />
      <OfflinePill />

      <View style={[styles.bodyWrap, isTablet ? styles.tabletWrap : undefined]}>
        <FlashList
          ref={listRef}
          contentContainerStyle={styles.listContent}
          data={messages}
          keyExtractor={keyExtractor}
          ListHeaderComponent={
            hasKey && !privacyAck ? (
              <View style={styles.heroCard}>
                <GeminiPrivacyNoticeCard title="Before using Luma Coach" />
              </View>
            ) : hasKey ? (
              <Card style={styles.heroCard} variant="ai">
                <View style={styles.heroHeader}>
                  <View style={[styles.aiDot, { backgroundColor: theme.colors.aiYellow }]}>
                    <Sparkles size={13} color="#14302E" strokeWidth={2} />
                  </View>
                  <Text style={[styles.heroTitle, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiBold }]}>
                    Ask Luma about your money
                  </Text>
                </View>
                <Text style={[styles.heroCopy, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular }]}>
                  Luma Coach checks your monthly summaries, budgets, goals, and top merchants.
                </Text>
                <View style={styles.chipsWrap}>
                  {COACH_SUGGESTED_PROMPTS.map((prompt) => (
                    <Chip key={prompt} label={prompt} onPress={() => void askCoach(prompt)} />
                  ))}
                </View>
              </Card>
            ) : (
              <View style={styles.heroCard}>
                <ConnectGeminiPrompt
                  featureName="Luma Coach"
                  onConnectPress={() => router.push('/connect-gemini')}
                />
              </View>
            )
          }
          renderItem={renderItem}
          showsVerticalScrollIndicator={false}
        />

        <View style={[styles.inputBar, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
          <TextInput
            accessibilityLabel="Ask Lumen Coach"
            editable={!sending && hasKey && privacyAck}
            onChangeText={setDraft}
            onSubmitEditing={() => void askCoach(draft)}
            placeholder={
              !hasKey
                ? 'Connect Gemini key above to chat…'
                : !privacyAck
                  ? 'Confirm privacy notice above to chat…'
                  : 'Ask about your spending…'
            }
            placeholderTextColor={theme.colors.textSecondary}
            returnKeyType="send"
            style={[styles.input, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiRegular }]}
            value={draft}
          />
          <PressableScale
            accessibilityLabel="Send question to coach"
            disabled={!hasKey || !privacyAck || sending || draft.trim().length === 0}
            onPress={() => void askCoach(draft)}
            style={[
              styles.sendTouch,
              !hasKey || !privacyAck || sending || draft.trim().length === 0
                ? styles.sendDisabled
                : undefined,
            ]}
          >
            <View style={[styles.sendBtn, { backgroundColor: theme.colors.primary }]}>
              <ArrowUp size={18} color={theme.colors.onPrimary} strokeWidth={2.2} />
            </View>
          </PressableScale>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

export default function CoachScreen() {
  return (
    <ErrorBoundary routeName="Coach">
      <CoachScreenContent />
    </ErrorBoundary>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  clearBtn: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  bodyWrap: { flex: 1, paddingHorizontal: 16, paddingBottom: 12 },
  tabletWrap: { maxWidth: 860, width: '100%', alignSelf: 'center', paddingHorizontal: 28 },
  listContent: { paddingTop: 14, paddingBottom: 16 },
  heroCard: { marginBottom: 16 },
  heroHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
  aiDot: { width: 22, height: 22, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  heroTitle: { fontSize: 18, letterSpacing: -0.3 },
  heroCopy: { fontSize: 13, lineHeight: 19, marginBottom: 12 },
  chipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  inputBar: { minHeight: 54, borderWidth: 1, borderRadius: 14, paddingLeft: 16, paddingRight: 6, flexDirection: 'row', alignItems: 'center', gap: 6 },
  input: { flex: 1, minHeight: 48, fontSize: 14 },
  sendTouch: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  sendDisabled: { opacity: 0.45 },
  sendBtn: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
});
