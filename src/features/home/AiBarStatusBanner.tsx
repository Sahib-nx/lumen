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
            backgroundColor: theme.colors.coralSoft,
            borderColor: theme.colors.coral,
          },
        ]}
      >
        <Text
          numberOfLines={2}
          style={[styles.statusText, { color: theme.colors.coral, fontFamily: theme.fontFamilies.uiMedium }]}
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
            backgroundColor: theme.colors.aiSurface,
            borderColor: theme.colors.aiBorder,
          },
        ]}
      >
        <View style={[styles.aiDot, { backgroundColor: theme.colors.aiYellow }]}>
          <Sparkles size={12} color="#14302E" strokeWidth={2} />
        </View>
        <Text style={[styles.statusText, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiMedium }]}>
          Luma queued log ready — tap to review “{readyEntry.text}”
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
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 6,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  aiDot: { width: 20, height: 20, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  statusText: { flex: 1, fontSize: 12 },
  retryBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 48, paddingHorizontal: 10 },
  queueNote: { fontSize: 12, paddingHorizontal: 8 },
});
