import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, View } from 'react-native';
import { useNetInfo } from '@react-native-community/netinfo';
import { useRouter } from 'expo-router';
import { ArrowUp, Camera, Mic, Sparkles } from 'lucide-react-native';

import { PressableScale } from '@/components';
import { MagicLogPreviewSheet } from '@/features/ai-log/MagicLogPreviewSheet';
import { parseMagicLog, tryParseLocalLearnedExpense } from '@/features/ai-log/magicLogApi';
import { useVoiceLog } from '@/features/ai-log/useVoiceLog';
import { VoiceWaveform } from '@/features/ai-log/VoiceWaveform';
import { ConnectGeminiPrompt } from '@/features/ai-setup/ConnectGeminiPrompt';
import { GeminiPrivacyNoticeCard } from '@/features/ai-setup/GeminiPrivacyNoticeCard';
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
import type { Category, CurrencyMeta } from '@/types/finance';

import { AiBarStatusBanner } from './AiBarStatusBanner';

export interface AiQuickLogBarProps {
  categories: Category[];
  currency: CurrencyMeta;
  onPressScan: () => void;
}

export function AiQuickLogBar({ categories, currency, onPressScan }: AiQuickLogBarProps) {
  const { theme } = useTheme();
  const router = useRouter();
  const netInfo = useNetInfo();
  const hasKey = useGeminiKeyStore((state) => state.hasKey);
  const keyInitialized = useGeminiKeyStore((state) => state.initialized);
  const privacyAck = useGeminiKeyStore((state) => state.privacyAck);
  const [inputText, setInputText] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorBanner, setErrorBanner] = useState<{ message: string; lastText: string } | null>(null);
  const [previewItems, setPreviewItems] = useState<AiExtractedExpense[]>([]);
  const [previewSource, setPreviewSource] = useState<'text' | 'voice'>('text');
  const [previewOpen, setPreviewOpen] = useState(false);
  const [activeQueueId, setActiveQueueId] = useState<string | null>(null);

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

  const submitNaturalLog = useCallback(
    async (rawText: string, source: 'text' | 'voice') => {
      const trimmed = rawText.trim();
      if (!trimmed || busy) return;
      if (categories.length === 0) {
        showToast({ message: 'Still loading categories — try in a moment.', variant: 'info' });
        return;
      }

      const localShortcut = tryParseLocalLearnedExpense(trimmed, categories);
      if (localShortcut) {
        void hapticSuccess();
        setInputText('');
        setActiveQueueId(null);
        setPreviewSource(source);
        setPreviewItems([localShortcut]);
        setPreviewOpen(true);
        return;
      }

      const isOffline = netInfo.isConnected === false || netInfo.isInternetReachable === false;
      if (isOffline) {
        useAiQueueStore.getState().enqueue(trimmed, source);
        setInputText('');
        setErrorBanner(null);
        void hapticLight();
        showToast({ message: 'Offline — queued for Luma and will parse once reconnected.', variant: 'info' });
        return;
      }

      setBusy(true);
      setErrorBanner(null);
      try {
        const items = await parseMagicLog(trimmed, categories);
        void hapticSuccess();
        setInputText('');
        setActiveQueueId(null);
        setPreviewSource(source);
        setPreviewItems(items);
        setPreviewOpen(true);
      } catch (error: unknown) {
        const aiErr = error instanceof AiServiceError ? error : mapToAiServiceError(error);
        if (aiErr.kind === 'offline') {
          useAiQueueStore.getState().enqueue(trimmed, source);
          setInputText('');
          showToast({ message: 'Offline — queued for Luma and will parse once reconnected.', variant: 'info' });
        } else {
          void hapticError();
          setErrorBanner({ message: aiErr.message, lastText: trimmed });
        }
      } finally {
        setBusy(false);
      }
    },
    [busy, categories, netInfo.isConnected, netInfo.isInternetReachable]
  );

  const { listening, transcript, volumeNormalized, startListening, stopListening } = useVoiceLog({
    onFinalTranscript: (finalText) => {
      setInputText(finalText);
      void submitNaturalLog(finalText, 'voice');
    },
  });

  const handleOpenReadyQueue = useCallback(() => {
    if (!readyEntry?.items) return;
    setActiveQueueId(readyEntry.id);
    setPreviewSource(readyEntry.source);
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

  return (
    <View style={styles.wrap}>
      <View
        style={[
          styles.bar,
          {
            backgroundColor: theme.colors.surface,
            borderColor: listening ? theme.colors.primary : theme.colors.border,
          },
          !theme.isDark ? theme.shadows.subtleCard : undefined,
        ]}
      >
        <View style={[styles.aiSparkBadge, { backgroundColor: theme.colors.aiYellow }]}>
          <Sparkles size={14} color="#14302E" strokeWidth={2} />
        </View>

        {listening ? (
          <View style={styles.voiceBox}>
            <VoiceWaveform active={listening} volumeNormalized={volumeNormalized} />
            <Text numberOfLines={1} style={[styles.voiceHint, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiMedium }]}>
              {transcript || 'Listening… release to log'}
            </Text>
          </View>
        ) : (
          <TextInput
            accessibilityLabel="Magic log input"
            editable={!busy}
            onChangeText={setInputText}
            onSubmitEditing={() => void submitNaturalLog(inputText, 'text')}
            placeholder={`Ask Luma to log: “Biryani ${currency.symbol}240 yesterday”`}
            placeholderTextColor={theme.colors.textSecondary}
            returnKeyType="send"
            style={[styles.input, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiRegular }]}
            value={inputText}
          />
        )}

        {busy ? (
          <View style={styles.iconBtn}>
            <ActivityIndicator color={theme.colors.primary} size="small" />
          </View>
        ) : inputText.trim().length > 0 && !listening ? (
          <PressableScale accessibilityLabel="Parse expense with AI" onPress={() => void submitNaturalLog(inputText, 'text')} style={styles.sendTouch}>
            <View style={[styles.sendBtn, { backgroundColor: theme.colors.primary }]}>
              <ArrowUp size={17} color={theme.colors.onPrimary} strokeWidth={2.2} />
            </View>
          </PressableScale>
        ) : null}

        <PressableScale
          accessibilityLabel="Hold to speak expense"
          haptic="selection"
          onPressIn={() => void startListening()}
          onPressOut={stopListening}
          style={[
            styles.iconBtn,
            listening ? { backgroundColor: theme.colors.primarySoft, borderRadius: 10 } : undefined,
          ]}
        >
          <Mic size={18} color={listening ? theme.colors.primary : theme.colors.textSecondary} strokeWidth={1.75} />
        </PressableScale>

        <PressableScale accessibilityLabel="Scan receipt photo" onPress={onPressScan} style={styles.iconBtn}>
          <Camera size={18} color={theme.colors.textSecondary} strokeWidth={1.75} />
        </PressableScale>
      </View>

      <AiBarStatusBanner
        errorBanner={errorBanner}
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
        onSaved={() => {
          if (activeQueueId) {
            useAiQueueStore.getState().removeEntry(activeQueueId);
            setActiveQueueId(null);
          }
        }}
        source={previewSource}
        visible={previewOpen}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  bar: { minHeight: 54, borderWidth: 1, borderRadius: 14, paddingLeft: 12, paddingRight: 6, flexDirection: 'row', alignItems: 'center', gap: 6 },
  aiSparkBadge: { width: 26, height: 26, borderRadius: 7, alignItems: 'center', justifyContent: 'center' },
  input: { flex: 1, minHeight: 48, fontSize: 14, paddingVertical: 8 },
  voiceBox: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 6, gap: 2 },
  voiceHint: { fontSize: 12 },
  iconBtn: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  sendTouch: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  sendBtn: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
});
