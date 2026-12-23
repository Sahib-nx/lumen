import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ArrowLeft, AudioLines, Trash2 } from 'lucide-react-native';

import { AppButton, Card, GlassHeader, PressableScale } from '@/components';
import { useTheme } from '@/theme';

import {
  clearLumaLiveSessionDiagnostics,
  listLumaLiveSessionDiagnostics,
  type LumaLiveSessionDiagnostic,
} from './lumaLiveDiagnostics';

const NOT_REPORTED = 'not reported';

function formatDuration(ms: number | null): string {
  if (ms === null) {
    return NOT_REPORTED;
  }
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) {
    return `${seconds}s`;
  }
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

function formatTimestamp(epochMs: number): string {
  const date = new Date(epochMs);
  return `${date.toLocaleDateString()} ${date.toLocaleTimeString()}`;
}

function formatCount(value: number | null): string {
  return value === null ? NOT_REPORTED : String(value);
}

function formatTokens(value: number | null): string {
  return value === null ? NOT_REPORTED : value.toLocaleString();
}

function UsageRow({ label, value }: { label: string; value: number | null }) {
  const { theme } = useTheme();
  return (
    <View style={styles.usageRow}>
      <Text
        maxFontSizeMultiplier={2}
        style={[styles.usageLabel, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular }]}
      >
        {label}
      </Text>
      <Text
        maxFontSizeMultiplier={2}
        style={[
          styles.usageValue,
          {
            color: value === null ? theme.colors.textMuted : theme.colors.textPrimary,
            fontFamily: theme.fontFamilies.uiMedium,
          },
        ]}
      >
        {formatTokens(value)}
      </Text>
    </View>
  );
}

function SessionCard({ record }: { record: LumaLiveSessionDiagnostic }) {
  const { theme } = useTheme();
  const disconnect = record.disconnect;
  return (
    <Card>
      <View style={styles.sessionHeader}>
        <Text
          maxFontSizeMultiplier={2}
          style={[styles.sessionTitle, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold }]}
        >
          {formatTimestamp(record.startedAt)}
        </Text>
        <View
          style={[
            styles.stateChip,
            { backgroundColor: record.quotaErrorCount > 0 ? 'rgba(242,184,181,0.18)' : 'rgba(105,165,145,0.18)' },
          ]}
        >
          <Text
            maxFontSizeMultiplier={2}
            style={[
              styles.stateChipText,
              {
                color: record.quotaErrorCount > 0 ? '#F2B8B5' : '#6FC2B5',
                fontFamily: theme.fontFamilies.uiMedium,
              },
            ]}
          >
            {record.quotaErrorCount > 0 ? `${record.quotaErrorCount} quota error(s)` : 'no quota errors'}
          </Text>
        </View>
      </View>
      <Text
        maxFontSizeMultiplier={2}
        style={[styles.sessionId, { color: theme.colors.textMuted, fontFamily: theme.fontFamilies.uiRegular }]}
      >
        {record.sessionId} · {formatDuration(record.durationMs)} · setup{' '}
        {record.setupCompleted ? 'complete' : 'incomplete'}
      </Text>

      <View style={styles.turnRow}>
        <Text
          maxFontSizeMultiplier={2}
          style={[styles.turnText, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiMedium }]}
        >
          User turns: {record.userTurnCount}
        </Text>
        <Text
          maxFontSizeMultiplier={2}
          style={[styles.turnText, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiMedium }]}
        >
          Luma turns: {record.assistantTurnCount}
        </Text>
        <Text
          maxFontSizeMultiplier={2}
          style={[styles.turnText, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiMedium }]}
        >
          Tool calls: {record.toolCallCount}
        </Text>
        <Text
          maxFontSizeMultiplier={2}
          style={[styles.turnText, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiMedium }]}
        >
          Reconnects: {record.reconnectionAttempts}
        </Text>
      </View>

      <Text
        maxFontSizeMultiplier={2}
        style={[styles.sectionLabel, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiSemiBold }]}
      >
        Usage (tokens)
      </Text>
      <UsageRow label="Input (all)" value={record.usage.inputTokenCount} />
      <UsageRow label="Output (all)" value={record.usage.outputTokenCount} />
      <UsageRow label="Total" value={record.usage.totalTokenCount} />
      <UsageRow label="Input audio" value={record.usage.inputAudioTokenCount} />
      <UsageRow label="Input text" value={record.usage.inputTextTokenCount} />
      <UsageRow label="Output audio" value={record.usage.outputAudioTokenCount} />
      <UsageRow label="Output text" value={record.usage.outputTextTokenCount} />
      <UsageRow label="Cached content" value={record.usage.cachedContentTokenCount} />
      <UsageRow label="Tool-use prompt" value={record.usage.toolUsePromptTokenCount} />
      <UsageRow label="Thoughts" value={record.usage.thoughtsTokenCount} />
      <Text
        maxFontSizeMultiplier={2}
        style={[styles.framesNote, { color: theme.colors.textMuted, fontFamily: theme.fontFamilies.uiRegular }]}
      >
        {record.usage.usageFramesReceived > 0
          ? `${record.usage.usageFramesReceived} usage frame(s) received`
          : 'No usage metadata frames received — fields above are not reported by the API, not zero.'}
      </Text>

      <Text
        maxFontSizeMultiplier={2}
        style={[styles.sectionLabel, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiSemiBold }]}
      >
        Disconnect
      </Text>
      <Text
        maxFontSizeMultiplier={2}
        style={[styles.disconnectText, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiRegular }]}
      >
        {disconnect
          ? `${disconnect.byClient ? 'Ended by user' : 'Server/transport'} · code ${formatCount(disconnect.code)} · ${disconnect.reason || 'no reason'}`
          : NOT_REPORTED}
      </Text>

      {record.errors.length > 0 ? (
        <View style={styles.errorList}>
          {record.errors.map((error) => (
            <Text
              key={`${error.at}-${error.kind}`}
              maxFontSizeMultiplier={2}
              style={[styles.errorText, { color: '#F2B8B5', fontFamily: theme.fontFamilies.uiRegular }]}
            >
              {new Date(error.at).toLocaleTimeString()} · {error.kind}
            </Text>
          ))}
        </View>
      ) : null}
    </Card>
  );
}

function LumaLiveDiagnosticsContent() {
  const { theme } = useTheme();
  const router = useRouter();
  const [records, setRecords] = useState(() => listLumaLiveSessionDiagnostics());

  const handleClear = useCallback(() => {
    clearLumaLiveSessionDiagnostics();
    setRecords([]);
  }, []);

  const ordered = [...records].reverse();

  return (
    <View style={[styles.flex, { backgroundColor: theme.colors.bg }]}>
      <GlassHeader
        leftAction={
          <PressableScale
            accessibilityLabel="Go back"
            onPress={() => router.back()}
            style={styles.headerBtn}
          >
            <ArrowLeft size={20} color={theme.colors.textPrimary} strokeWidth={1.75} />
          </PressableScale>
        }
        title="Luma Live Diagnostics"
      />
      <ScrollView contentContainerStyle={styles.content} style={styles.flex}>
        <View style={styles.introRow}>
          <View style={styles.introTextWrap}>
            <Text
              maxFontSizeMultiplier={2}
              style={[styles.introText, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular }]}
            >
              Last {ordered.length} Gemini Live session(s) on this device. Development-only. No audio, transcripts, or keys
              are stored.
            </Text>
          </View>
          <PressableScale
            accessibilityLabel="Clear diagnostics records"
            disabled={ordered.length === 0}
            onPress={handleClear}
            style={styles.clearBtn}
          >
            <Trash2 size={18} color={theme.colors.textSecondary} strokeWidth={1.75} />
          </PressableScale>
        </View>
        {ordered.length === 0 ? (
          <Card>
            <View style={styles.emptyWrap}>
              <AudioLines size={28} color={theme.colors.textMuted} strokeWidth={1.5} />
              <Text
                maxFontSizeMultiplier={2}
                style={[styles.emptyText, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular }]}
              >
                No recorded sessions yet. Talk to Luma and finished sessions will appear here.
              </Text>
            </View>
          </Card>
        ) : (
          ordered.map((record) => <SessionCard key={record.sessionId} record={record} />)
        )}
        <View style={styles.refreshWrap}>
          <AppButton
            fullWidth
            label="Refresh"
            onPress={() => setRecords(listLumaLiveSessionDiagnostics())}
            variant="secondary"
          />
        </View>
      </ScrollView>
    </View>
  );
}

export function LumaLiveDiagnosticsScreen() {
  const { theme } = useTheme();
  if (!__DEV__) {
    return (
      <View style={[styles.flex, styles.locked, { backgroundColor: theme.colors.bg }]}>
        <Text
          maxFontSizeMultiplier={2}
          style={[styles.lockedText, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiMedium }]}
        >
          Luma Live diagnostics are only available in development builds.
        </Text>
      </View>
    );
  }
  return <LumaLiveDiagnosticsContent />;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  headerBtn: { padding: 8 },
  content: { padding: 16, gap: 12, paddingBottom: 32 },
  introRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  introTextWrap: { flex: 1 },
  introText: { fontSize: 12.5, lineHeight: 18 },
  clearBtn: { padding: 8 },
  sessionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  sessionTitle: { fontSize: 14 },
  stateChip: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 999 },
  stateChipText: { fontSize: 11 },
  sessionId: { fontSize: 11.5, marginTop: 4 },
  turnRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 10 },
  turnText: { fontSize: 12.5 },
  sectionLabel: { fontSize: 12, marginTop: 12, marginBottom: 4 },
  usageRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 2 },
  usageLabel: { fontSize: 12.5 },
  usageValue: { fontSize: 12.5 },
  framesNote: { fontSize: 11, marginTop: 6 },
  disconnectText: { fontSize: 12.5 },
  errorList: { marginTop: 10, gap: 2 },
  errorText: { fontSize: 11.5 },
  emptyWrap: { alignItems: 'center', gap: 10, paddingVertical: 20 },
  emptyText: { textAlign: 'center', fontSize: 12.5, lineHeight: 18 },
  refreshWrap: { marginTop: 8 },
  locked: { alignItems: 'center', justifyContent: 'center', padding: 32 },
  lockedText: { textAlign: 'center', fontSize: 13, lineHeight: 19 },
});
