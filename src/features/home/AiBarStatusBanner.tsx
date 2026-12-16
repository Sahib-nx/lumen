import { StyleSheet, Text, View } from 'react-native';
import { RotateCcw, Sparkles } from 'lucide-react-native';

import { PressableScale } from '@/components';
import type { QueuedAiLogEntry } from '@/lib/ai';
import { useTheme } from '@/theme';

export interface AiBarStatusBannerProps {
  errorBanner: { message: string; lastText: string } | null;
  readyEntry: QueuedAiLogEntry | undefined;
  pendingCount: number;
  onRetry: (lastText: string) => void;
  onOpenReady: () => void;
}

export function AiBarStatusBanner({
  errorBanner,
  readyEntry,
  pendingCount,
  onRetry,
  onOpenReady,
}: AiBarStatusBannerProps) {
  const { theme } = useTheme();

  if (errorBanner) {
    return (
      <View
        style={[
          styles.statusPill,
          {
            backgroundColor: 'rgba(248, 113, 113, 0.14)',
            borderColor: 'rgba(248, 113, 113, 0.32)',
          },
        ]}
      >
        <Text
          numberOfLines={2}
          style={[styles.statusText, { color: theme.colors.danger, fontFamily: theme.fontFamilies.uiMedium }]}
        >
          {errorBanner.message}
        </Text>
        <PressableScale
          accessibilityLabel="Retry AI parse"
          onPress={() => onRetry(errorBanner.lastText)}
          style={styles.retryBtn}
        >
          <RotateCcw size={14} color={theme.colors.textPrimary} strokeWidth={1.75} />
          <Text style={{ color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold, fontSize: 12 }}>
            Retry
          </Text>
        </PressableScale>
      </View>
    );
  }

  if (readyEntry) {
    return (
      <PressableScale
        onPress={onOpenReady}
        style={[
          styles.statusPill,
          {
            backgroundColor: 'rgba(34, 211, 238, 0.12)',
            borderColor: 'rgba(34, 211, 238, 0.3)',
          },
        ]}
      >
        <Sparkles size={14} color={theme.colors.accent} strokeWidth={1.75} />
        <Text style={[styles.statusText, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiMedium }]}>
          Queued AI log ready — tap to review “{readyEntry.text}”
        </Text>
      </PressableScale>
    );
  }

  if (pendingCount > 0) {
    return (
      <Text style={[styles.queueNote, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular }]}>
        {pendingCount} AI {pendingCount === 1 ? 'log' : 'logs'} waiting to sync when online
      </Text>
    );
  }

  return null;
}

const styles = StyleSheet.create({
  statusPill: {
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 6,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  statusText: { flex: 1, fontSize: 12 },
  retryBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 48, paddingHorizontal: 10 },
  queueNote: { fontSize: 12, paddingHorizontal: 8 },
});
