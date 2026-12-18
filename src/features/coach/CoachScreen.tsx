import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FlatList,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { useRouter } from 'expo-router';
import { ArrowUp, Mic, Sparkles, Square, Trash2 } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  Card,
  Chip,
  ErrorBoundary,
  GlassHeader,
  OfflinePill,
  PressableScale,
} from '@/components';
import { useVoiceLog } from '@/features/ai-log/useVoiceLog';
import { VoiceWaveform } from '@/features/ai-log/VoiceWaveform';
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

import {
  COACH_SUGGESTED_PROMPTS,
  getCoachGreeting,
  streamCoachReply,
} from './coachApi';
import { loadCompactCoachContext } from './coachContext';
import { CoachMessageRow } from './CoachMessageRow';
import { useCoachStore, type CoachMessage } from './coachStore';

function CoachScreenContent() {
  const { theme } = useTheme();
  const router = useRouter();
  const { isTablet } = useBreakpoint();
  const insets = useSafeAreaInsets();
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
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const listRef = useRef<FlatList<CoachMessage> | null>(null);
  const isNearBottomRef = useRef(true);
  const sendingRef = useRef(false);

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvent, () => {
      setKeyboardOpen(true);
      if (isNearBottomRef.current) {
        setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 80);
      }
    });
    const hideSub = Keyboard.addListener(hideEvent, () => setKeyboardOpen(false));
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const askCoach = useCallback(
    async (question: string) => {
      const trimmed = question.trim();
      if (!trimmed || sendingRef.current) return;

      sendingRef.current = true;
      void hapticSelection();
      setDraft('');
      setSending(true);
      isNearBottomRef.current = true;

      const priorHistory = useCoachStore.getState().messages;
      const userId = `u_${Date.now()}`;
      const coachId = `c_${Date.now() + 1}`;
      const nowIso = new Date().toISOString();

      appendMessage({ id: userId, role: 'user', text: trimmed, createdAtIso: nowIso });
      appendMessage({ id: coachId, role: 'coach', text: '', createdAtIso: nowIso, streaming: true });
      setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 60);

      try {
        const context = await loadCompactCoachContext(profile, categories, budgets);
        const finalReply = await streamCoachReply({
          userQuestion: trimmed,
          recentMessages: priorHistory,
          context,
          onChunk: (partial) => updateMessage(coachId, { text: partial, streaming: true }, false),
        });
        updateMessage(coachId, { text: finalReply, streaming: false }, true);
        if (isNearBottomRef.current) {
          setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 90);
        }
        void hapticSuccess();
      } catch (error: unknown) {
        void hapticError();
        const mapped = mapToAiServiceError(error);
        const friendlyMessage =
          mapped.kind === 'offline'
            ? "You're offline. Connect to the internet and tap Retry to ask Luma Coach."
            : mapped.message;
        updateMessage(coachId, { text: '', streaming: false, errorMessage: friendlyMessage }, true);
      } finally {
        sendingRef.current = false;
        setSending(false);
      }
    },
    [appendMessage, budgets, categories, profile, updateMessage]
  );

  const {
    listening,
    stopping,
    transcript,
    volumeNormalized,
    locale,
    setLocale,
    toggleListening,
  } = useVoiceLog({
    onFinalTranscript: (spokenQuestion) => {
      void askCoach(spokenQuestion);
    },
  });

  const handleScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
    const distanceFromBottom = contentSize.height - (contentOffset.y + layoutMeasurement.height);
    isNearBottomRef.current = distanceFromBottom < 120;
  }, []);

  const handleContentSizeChange = useCallback(() => {
    if (isNearBottomRef.current && messages.length > 0) {
      listRef.current?.scrollToEnd({ animated: false });
    }
  }, [messages.length]);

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

  const firstName = profile?.name?.split(' ')[0];
  const coachGreeting = getCoachGreeting(firstName);
  const canChat = hasKey && privacyAck && !sending;
  const isRecording = listening || stopping;

  return (
    <KeyboardAvoidingView
      behavior="padding"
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
        subtitle="Grounded in your 30-day budget"
        title="Coach"
      />
      <OfflinePill />

      <View
        style={[
          styles.bodyWrap,
          isTablet ? styles.tabletWrap : undefined,
          { paddingBottom: keyboardOpen ? 8 : Math.max(12, insets.bottom > 0 ? 12 : 12) },
        ]}
      >
        <FlatList
          ref={listRef}
          contentContainerStyle={styles.listContent}
          data={messages}
          keyboardDismissMode="interactive"
          keyboardShouldPersistTaps="handled"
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
                  <Text
                    maxFontSizeMultiplier={2}
                    style={[styles.heroTitle, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiBold }]}
                  >
                    {coachGreeting}
                  </Text>
                </View>
                <Text
                  maxFontSizeMultiplier={2}
                  style={[styles.heroCopy, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular }]}
                >
                  Luma Coach checks your 30-day budget pace, carryover, goals, and top merchants. Ask by text or tap the mic to speak.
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
          onContentSizeChange={handleContentSizeChange}
          onScroll={handleScroll}
          removeClippedSubviews={false}
          renderItem={renderItem}
          scrollEventThrottle={100}
          showsVerticalScrollIndicator
          style={styles.listFlex}
        />

        <View
          style={[
            styles.inputBar,
            {
              backgroundColor: theme.colors.surface,
              borderColor: isRecording ? theme.colors.primary : theme.colors.border,
            },
          ]}
        >
          {isRecording ? (
            <View style={styles.voiceBox}>
              <VoiceWaveform active={listening} volumeNormalized={volumeNormalized} />
              <Text
                numberOfLines={3}
                style={[
                  styles.voiceHint,
                  { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiMedium },
                ]}
              >
                {stopping
                  ? transcript || 'Sending question…'
                  : transcript || 'Listening… tap mic again to ask'}
              </Text>
            </View>
          ) : (
            <TextInput
              accessibilityLabel="Ask Lumen Coach"
              editable={canChat}
              multiline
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
              style={[
                styles.input,
                { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiRegular },
              ]}
              value={draft}
            />
          )}

          {canChat && !isRecording ? (
            <PressableScale
              accessibilityLabel={`Voice language ${locale === 'hi-IN' ? 'Hindi' : 'English and Hinglish'}. Tap to switch`}
              haptic="selection"
              onPress={() => setLocale(locale === 'en-IN' ? 'hi-IN' : 'en-IN')}
              style={[
                styles.langBadge,
                {
                  backgroundColor: theme.colors.surfaceSecondary,
                  borderColor: theme.colors.border,
                },
              ]}
            >
              <Text
                style={[
                  styles.langBadgeText,
                  { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiSemiBold },
                ]}
              >
                {locale === 'hi-IN' ? 'HI' : 'EN'}
              </Text>
            </PressableScale>
          ) : null}

          <PressableScale
            accessibilityLabel={isRecording ? 'Stop voice recording' : 'Tap to speak question'}
            accessibilityState={{ selected: isRecording }}
            disabled={!canChat || stopping}
            haptic="selection"
            onPress={() => void toggleListening()}
            style={[
              styles.micBtn,
              !canChat || stopping ? styles.sendDisabled : undefined,
              isRecording ? { backgroundColor: theme.colors.primarySoft, borderRadius: 12 } : undefined,
            ]}
          >
            {isRecording ? (
              <Square
                size={16}
                color={theme.colors.primary}
                fill={theme.colors.primary}
                strokeWidth={2}
              />
            ) : (
              <Mic size={18} color={theme.colors.textSecondary} strokeWidth={1.75} />
            )}
          </PressableScale>

          {!isRecording ? (
            <PressableScale
              accessibilityLabel="Send question to coach"
              disabled={!canChat || draft.trim().length === 0}
              onPress={() => void askCoach(draft)}
              style={[
                styles.sendTouch,
                !canChat || draft.trim().length === 0 ? styles.sendDisabled : undefined,
              ]}
            >
              <View style={[styles.sendBtn, { backgroundColor: theme.colors.primary }]}>
                <ArrowUp size={18} color={theme.colors.onPrimary} strokeWidth={2.2} />
              </View>
            </PressableScale>
          ) : null}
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
  bodyWrap: { flex: 1, paddingHorizontal: 16 },
  tabletWrap: { maxWidth: 860, width: '100%', alignSelf: 'center', paddingHorizontal: 28 },
  listFlex: { flex: 1 },
  listContent: { paddingTop: 14, paddingBottom: 20, flexGrow: 1 },
  heroCard: { marginBottom: 16 },
  heroHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginBottom: 6 },
  aiDot: { width: 22, height: 22, borderRadius: 6, alignItems: 'center', justifyContent: 'center', marginTop: 2, flexShrink: 0 },
  heroTitle: { flex: 1, minWidth: 0, fontSize: 17, lineHeight: 23, letterSpacing: -0.3 },
  heroCopy: { fontSize: 13, lineHeight: 19, marginBottom: 12 },
  chipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  inputBar: {
    minHeight: 54,
    borderWidth: 1,
    borderRadius: 14,
    paddingLeft: 14,
    paddingRight: 6,
    paddingVertical: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  input: { flex: 1, minHeight: 42, maxHeight: 110, fontSize: 14, paddingVertical: 6 },
  voiceBox: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 6, gap: 4 },
  voiceHint: { fontSize: 12, lineHeight: 17, textAlign: 'center' },
  langBadge: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 7,
    paddingVertical: 4,
    minHeight: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  langBadgeText: { fontSize: 11 },
  micBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  sendTouch: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  sendDisabled: { opacity: 0.45 },
  sendBtn: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
});
