import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, View } from 'react-native';
import { useNetInfo } from '@react-native-community/netinfo';
import { useRouter } from 'expo-router';
import { ArrowUp, Camera, Mic, Sparkles, Square } from 'lucide-react-native';

import { PressableScale } from '@/components';
import { MagicLogPreviewSheet } from '@/features/ai-log/MagicLogPreviewSheet';
import {
  isLikelyEditOrDeleteCommand,
  parseMagicLog,
  parseNaturalAiCommand,
  tryParseLocalLearnedExpense,
} from '@/features/ai-log/magicLogApi';
import { useVoiceLog } from '@/features/ai-log/useVoiceLog';
import { VoiceWaveform } from '@/features/ai-log/VoiceWaveform';
import { ConnectGeminiPrompt } from '@/features/ai-setup/ConnectGeminiPrompt';
import { GeminiPrivacyNoticeCard } from '@/features/ai-setup/GeminiPrivacyNoticeCard';
import {
  commitExtractedTransactions,
  executeAiDeleteCommand,
  executeAiEditCommand,
} from '@/features/transactions/api';
import {
  AiServiceError,
  flushAiOfflineQueue,
  mapToAiServiceError,
  syncMerchantMemoryCache,
  useAiQueueStore,
  useGeminiKeyStore,
  type AiExtractedExpense,
} from '@/lib/ai';
import { hapticError, hapticLight, hapticSuccess } from '@/lib/haptics';
import { showToast } from '@/lib/toastStore';
import { useTheme } from '@/theme';
import type { Category, CurrencyMeta, ExpenseTransaction } from '@/types/finance';

import { AiBarStatusBanner } from './AiBarStatusBanner';

export interface AiQuickLogBarProps {
  categories: Category[];
  currency: CurrencyMeta;
  recentTransactions?: readonly ExpenseTransaction[];
  onPressScan: () => void;
}

const VOICE_AUTO_SAVE_CONFIDENCE = 0.8;
const DUPLICATE_SUBMIT_WINDOW_MS = 4_000;

export function AiQuickLogBar({
  categories,
  currency,
  recentTransactions = [],
  onPressScan,
}: AiQuickLogBarProps) {
  const { theme } = useTheme();
  const router = useRouter();
  const netInfo = useNetInfo();
  const hasKey = useGeminiKeyStore((state) => state.hasKey);
  const keyInitialized = useGeminiKeyStore((state) => state.initialized);
  const privacyAck = useGeminiKeyStore((state) => state.privacyAck);
  const [inputText, setInputText] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorBanner, setErrorBanner] = useState<{
    message: string;
    lastText: string;
    retryable?: boolean;
  } | null>(null);
  const [clarificationQuestion, setClarificationQuestion] = useState<string | null>(null);
  const [actionConfirmation, setActionConfirmation] = useState<{
    message: string;
    onUndo?: () => void;
  } | null>(null);
  const [previewItems, setPreviewItems] = useState<AiExtractedExpense[]>([]);
  const [previewSource, setPreviewSource] = useState<'text' | 'voice'>('text');
  const [previewTranscript, setPreviewTranscript] = useState<string | undefined>(undefined);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [activeQueueId, setActiveQueueId] = useState<string | null>(null);
  const submitLockRef = useRef(false);
  const lastCompletedRef = useRef<{ text: string; key: string; atMs: number } | null>(null);

  const queueEntries = useAiQueueStore((state) => state.entries);
  const readyEntry = queueEntries.find((entry) => entry.status === 'ready' && entry.items?.length);
  const pendingCount = queueEntries.filter((e) => e.status === 'pending' || e.status === 'processing').length;

  useEffect(() => {
    void syncMerchantMemoryCache();
  }, []);

  useEffect(() => {
    const isOnline = netInfo.isConnected !== false && netInfo.isInternetReachable !== false;
    if (isOnline && categories.length > 0 && pendingCount > 0) {
      void flushAiOfflineQueue(categories, parseMagicLog);
    }
  }, [categories, netInfo.isConnected, netInfo.isInternetReachable, pendingCount]);

  const applyConfirmedBanner = useCallback(
    (
      message: string,
      undo?: () => Promise<unknown>,
      undoToastMsg = 'Undid change.'
    ) => {
      const runUndo = undo
        ? () => {
            void undo()
              .then(() => {
                setActionConfirmation(null);
                showToast({ message: undoToastMsg, variant: 'info' });
              })
              .catch((err: unknown) => {
                showToast({
                  message: err instanceof Error ? err.message : 'Could not undo change.',
                  variant: 'danger',
                });
              });
          }
        : undefined;
      setActionConfirmation({
        message,
        onUndo: runUndo,
      });
      showToast({
        message,
        variant: message.startsWith('Queued') ? 'info' : 'success',
        actionLabel: undo ? 'Undo' : undefined,
        onAction: runUndo,
      });
    },
    []
  );

  const handleParsedCreate = useCallback(
    async (
      items: AiExtractedExpense[],
      rawText: string,
      source: 'text' | 'voice',
      requestKey: string,
      fromQueue = false
    ) => {
      const canAutoPersistVoice =
        source === 'voice' &&
        !fromQueue &&
        items.length > 0 &&
        items.every(
          (item) =>
            item.amountMajor > 0 &&
            item.merchant.trim().length > 0 &&
            item.confidence >= VOICE_AUTO_SAVE_CONFIDENCE
        );

      if (canAutoPersistVoice) {
        try {
          const result = await commitExtractedTransactions({
            items: items.map((item) => ({ ...item, originalCategoryId: item.categoryId })),
            categories,
            currency,
            source: 'voice',
            requestKey,
          });
          void hapticSuccess();
          setPreviewOpen(false);
          setInputText('');
          setErrorBanner(null);
          setClarificationQuestion(null);
          setActiveQueueId(null);
          applyConfirmedBanner(result.confirmationMessage, result.undo, 'Undid voice transaction.');
        } catch (persistErr: unknown) {
          void hapticError();
          setErrorBanner({
            message:
              persistErr instanceof Error
                ? persistErr.message
                : 'Could not save transaction. Please try again.',
            lastText: rawText,
          });
        }
        return;
      }

      void hapticSuccess();
      setErrorBanner(null);
      setClarificationQuestion(null);
      setActiveQueueId(null);
      setPreviewSource(source);
      setPreviewTranscript(source === 'voice' ? rawText : undefined);
      setPreviewItems(items);
      setPreviewOpen(true);
    },
    [applyConfirmedBanner, categories, currency]
  );

  const submitNaturalLog = useCallback(
    async (rawText: string, source: 'text' | 'voice') => {
      const trimmed = rawText.trim();
      if (!trimmed || busy || submitLockRef.current) return;
      if (categories.length === 0) {
        showToast({ message: 'Still loading categories — try in a moment.', variant: 'info' });
        return;
      }

      const normalizedLower = trimmed.toLowerCase();
      const nowMs = Date.now();
      const reuseSameWindow =
        lastCompletedRef.current &&
        lastCompletedRef.current.text === normalizedLower &&
        nowMs - lastCompletedRef.current.atMs < DUPLICATE_SUBMIT_WINDOW_MS;
      const requestKey = reuseSameWindow
        ? lastCompletedRef.current!.key
        : `${source}_${nowMs}_${trimmed.slice(0, 24)}`;

      submitLockRef.current = true;
      setActionConfirmation(null);
      setClarificationQuestion(null);

      try {
        const localShortcut = tryParseLocalLearnedExpense(trimmed, categories);
        if (localShortcut) {
          await handleParsedCreate([localShortcut], trimmed, source, requestKey);
          lastCompletedRef.current = { text: normalizedLower, key: requestKey, atMs: Date.now() };
          return;
        }

        const isOffline = netInfo.isConnected === false || netInfo.isInternetReachable === false;
        if (isOffline) {
          if (isLikelyEditOrDeleteCommand(trimmed)) {
            void hapticError();
            setErrorBanner({
              message:
                'You are offline — connect to use AI edit/delete commands, or tap a transaction below.',
              lastText: trimmed,
              retryable: false,
            });
            return;
          }

          useAiQueueStore.getState().enqueue(trimmed, source);
          setInputText('');
          setErrorBanner(null);
          void hapticLight();
          showToast({
            message:
              'Offline — network is needed for Gemini parsing. Queued to parse online, or tap + to add manually.',
            variant: 'info',
          });
          return;
        }

        setBusy(true);
        setErrorBanner(null);
        const commandResult = await parseNaturalAiCommand(trimmed, categories);
        lastCompletedRef.current = { text: normalizedLower, key: requestKey, atMs: Date.now() };

        if (commandResult.kind === 'clarify') {
          void hapticLight();
          setClarificationQuestion(commandResult.question);
          return;
        }

        if (commandResult.kind === 'edit') {
          const outcome = await executeAiEditCommand({
            command: commandResult.command,
            recentTransactions,
            categories,
            currency,
            requestKey,
          });
          if (outcome.status === 'clarify') {
            void hapticLight();
            setClarificationQuestion(outcome.question);
            return;
          }
          void hapticSuccess();
          setInputText('');
          applyConfirmedBanner(outcome.message, outcome.undo, 'Reverted transaction edit.');
          return;
        }

        if (commandResult.kind === 'delete') {
          const outcome = await executeAiDeleteCommand({
            command: commandResult.command,
            recentTransactions,
            currency,
            requestKey,
          });
          if (outcome.status === 'clarify') {
            void hapticLight();
            setClarificationQuestion(outcome.question);
            return;
          }
          void hapticSuccess();
          setInputText('');
          applyConfirmedBanner(outcome.message, outcome.undo, 'Restored deleted transaction.');
          return;
        }

        await handleParsedCreate(commandResult.items, trimmed, source, requestKey);
      } catch (error: unknown) {
        const aiErr = error instanceof AiServiceError ? error : mapToAiServiceError(error);
        if (aiErr.kind === 'offline') {
          if (isLikelyEditOrDeleteCommand(trimmed)) {
            void hapticError();
            setErrorBanner({
              message:
                'You are offline — connect to run AI edit/delete commands.',
              lastText: trimmed,
              retryable: true,
            });
          } else {
            useAiQueueStore.getState().enqueue(trimmed, source);
            setInputText('');
            showToast({
              message:
                'Offline — network is needed for Gemini parsing. Queued for when you reconnect.',
              variant: 'info',
            });
          }
        } else {
          void hapticError();
          setErrorBanner({ message: aiErr.message, lastText: trimmed, retryable: true });
        }
      } finally {
        submitLockRef.current = false;
        setBusy(false);
      }
    },
    [
      applyConfirmedBanner,
      busy,
      categories,
      currency,
      handleParsedCreate,
      netInfo.isConnected,
      netInfo.isInternetReachable,
      recentTransactions,
    ]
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
    onFinalTranscript: (finalText) => {
      setInputText(finalText);
      void submitNaturalLog(finalText, 'voice');
    },
  });

  const handleReparseFromPreview = useCallback(
    async (editedText: string) => {
      setInputText(editedText);
      await submitNaturalLog(editedText, 'voice');
    },
    [submitNaturalLog]
  );

  const handleOpenReadyQueue = useCallback(() => {
    if (!readyEntry?.items) return;
    setActiveQueueId(readyEntry.id);
    setPreviewSource(readyEntry.source);
    setPreviewTranscript(readyEntry.source === 'voice' ? readyEntry.text : undefined);
    setPreviewItems(readyEntry.items);
    setPreviewOpen(true);
  }, [readyEntry]);

  if (keyInitialized && !hasKey) {
    return (
      <ConnectGeminiPrompt
        featureName="Magic Log, Voice & Receipt Scan"
        onConnectPress={() => router.push('/connect-gemini')}
      />
    );
  }

  if (keyInitialized && hasKey && !privacyAck) {
    return <GeminiPrivacyNoticeCard title="Before using Gemini AI" />;
  }

  const isRecording = listening || stopping;

  return (
    <View style={styles.wrap}>
      <View
        style={[
          styles.bar,
          {
            backgroundColor: theme.colors.surface,
            borderColor: isRecording ? theme.colors.primary : theme.colors.border,
          },
          !theme.isDark ? theme.shadows.subtleCard : undefined,
        ]}
      >
        <View style={[styles.aiSparkBadge, { backgroundColor: theme.colors.aiYellow }]}>
          <Sparkles size={14} color="#14302E" strokeWidth={2} />
        </View>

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
                ? transcript || 'Finishing transcription…'
                : transcript || 'Listening… tap mic again to stop'}
            </Text>
          </View>
        ) : (
          <TextInput
            accessibilityLabel="Magic log input"
            editable={!busy}
            multiline
            onChangeText={setInputText}
            onSubmitEditing={() => void submitNaturalLog(inputText, 'text')}
            placeholder={`Log: “Chai ${currency.symbol}180 cash”`}
            placeholderTextColor={theme.colors.textSecondary}
            returnKeyType="send"
            style={[
              styles.input,
              { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiRegular },
            ]}
            value={inputText}
          />
        )}

        {!isRecording && !busy ? (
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

        {busy ? (
          <View style={styles.iconBtn}>
            <ActivityIndicator color={theme.colors.primary} size="small" />
          </View>
        ) : inputText.trim().length > 0 && !isRecording ? (
          <PressableScale
            accessibilityLabel="Parse expense with AI"
            onPress={() => void submitNaturalLog(inputText, 'text')}
            style={styles.sendTouch}
          >
            <View style={[styles.sendBtn, { backgroundColor: theme.colors.primary }]}>
              <ArrowUp size={17} color={theme.colors.onPrimary} strokeWidth={2.2} />
            </View>
          </PressableScale>
        ) : null}

        <PressableScale
          accessibilityLabel={isRecording ? 'Stop voice recording' : 'Tap to speak expense'}
          accessibilityState={{ selected: isRecording }}
          disabled={busy || stopping}
          haptic="selection"
          onPress={() => void toggleListening()}
          style={[
            styles.iconBtn,
            isRecording
              ? { backgroundColor: theme.colors.primarySoft, borderRadius: 12 }
              : undefined,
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

        <PressableScale
          accessibilityLabel="Scan receipt photo"
          disabled={isRecording}
          onPress={onPressScan}
          style={styles.iconBtn}
        >
          <Camera size={18} color={theme.colors.textSecondary} strokeWidth={1.75} />
        </PressableScale>
      </View>

      <AiBarStatusBanner
        actionConfirmation={actionConfirmation}
        clarificationQuestion={clarificationQuestion}
        errorBanner={errorBanner}
        onDismissConfirmation={() => setActionConfirmation(null)}
        onOpenReady={handleOpenReadyQueue}
        onRetry={(txt) => void submitNaturalLog(txt, 'text')}
        pendingCount={pendingCount}
        readyEntry={readyEntry}
      />

      <MagicLogPreviewSheet
        categories={categories}
        currency={currency}
        items={previewItems}
        onClose={() => setPreviewOpen(false)}
        onReparseTranscript={handleReparseFromPreview}
        onSaved={() => {
          setInputText('');
          setPreviewTranscript(undefined);
          if (activeQueueId) {
            useAiQueueStore.getState().removeEntry(activeQueueId);
            setActiveQueueId(null);
          }
        }}
        rawTranscript={previewTranscript}
        source={previewSource}
        visible={previewOpen}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  bar: {
    minHeight: 54,
    borderWidth: 1,
    borderRadius: 14,
    paddingLeft: 12,
    paddingRight: 6,
    paddingVertical: 3,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  aiSparkBadge: { width: 26, height: 26, borderRadius: 7, alignItems: 'center', justifyContent: 'center' },
  input: { flex: 1, minHeight: 44, maxHeight: 110, fontSize: 14, paddingVertical: 8 },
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
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  sendTouch: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  sendBtn: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
});
