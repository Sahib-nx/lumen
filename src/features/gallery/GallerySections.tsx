import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Moon, Receipt, Sparkles, Sun, WifiOff } from 'lucide-react-native';

import {
  AnimatedNumber,
  AppButton,
  type AppButtonState,
  Card,
  Chip,
  EmptyState,
  OfflinePill,
  PressableScale,
  ProgressRing,
  Skeleton,
} from '@/components';
import { showToast } from '@/lib/toastStore';
import { useTheme, type ThemeMode } from '@/theme';

const MODES: readonly ThemeMode[] = ['dark', 'light', 'system'];
const RING_STEPS = [0.28, 0.68, 0.94] as const;

export function GalleryOverviewSection({ onOpenSheet }: { onOpenSheet: () => void }) {
  const { theme, mode, setMode } = useTheme();
  const [asyncState, setAsyncState] = useState<AppButtonState>('idle');
  const [errorState, setErrorState] = useState<AppButtonState>('error');
  const [amount, setAmount] = useState(14850);
  const [ringIndex, setRingIndex] = useState(1);
  const [showOfflinePreview, setShowOfflinePreview] = useState(true);
  const [selectedChip, setSelectedChip] = useState('food');

  const triggerAsyncCycle = useCallback(() => {
    setAsyncState('loading');
    setTimeout(() => {
      setAsyncState('success');
    }, 900);
  }, []);

  const triggerErrorShake = useCallback(() => {
    setErrorState('idle');
    setTimeout(() => setErrorState('error'), 30);
  }, []);

  return (
    <View style={styles.stack}>
      <Card>
        <Text style={[styles.sectionTitle, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold }]}>
          Theme & Offline Pill
        </Text>
        <View style={styles.rowWrap}>
          {MODES.map((entry) => (
            <Chip
              key={entry}
              icon={
                entry === 'dark' ? (
                  <Moon size={14} color={theme.colors.textPrimary} strokeWidth={1.75} />
                ) : entry === 'light' ? (
                  <Sun size={14} color={theme.colors.textPrimary} strokeWidth={1.75} />
                ) : undefined
              }
              label={entry.charAt(0).toUpperCase() + entry.slice(1)}
              onPress={() => setMode(entry)}
              selected={mode === entry}
            />
          ))}
          <Chip
            icon={<WifiOff size={14} color={theme.colors.warning} strokeWidth={1.75} />}
            label={showOfflinePreview ? 'Hide Offline Pill' : 'Show Offline Pill'}
            onPress={() => setShowOfflinePreview((prev) => !prev)}
            selected={showOfflinePreview}
          />
        </View>
        <OfflinePill forceVisible={showOfflinePreview} />
      </Card>

      <Card variant="hero">
        <View style={styles.heroRow}>
          <View style={styles.heroCol}>
            <Text style={[styles.caption, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiMedium }]}>
              HERO CARD + ANIMATED NUMBER
            </Text>
            <AnimatedNumber value={amount} />
            <PressableScale
              onPress={() => setAmount((prev) => (prev === 14850 ? 28490 : 14850))}
              style={styles.inlineLink}
            >
              <Text style={{ color: theme.colors.accent, fontFamily: theme.fontFamilies.uiSemiBold, fontSize: 13 }}>
                Tap to count up →
              </Text>
            </PressableScale>
          </View>
          <PressableScale onPress={() => setRingIndex((prev) => (prev + 1) % RING_STEPS.length)}>
            <ProgressRing
              centerLabel={`${Math.round(RING_STEPS[ringIndex] * 100)}%`}
              centerSublabel="Tap ring"
              progress={RING_STEPS[ringIndex]}
              size={102}
            />
          </PressableScale>
        </View>
      </Card>

      <Card variant="elevated">
        <Text style={[styles.sectionTitle, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold }]}>
          AppButton Variants & Async States
        </Text>
        <View style={styles.stackTight}>
          <AppButton
            icon={<Sparkles size={16} color="#F5F7FF" strokeWidth={1.75} />}
            label="Save Expense (Async)"
            onPress={triggerAsyncCycle}
            onResetState={() => setAsyncState('idle')}
            state={asyncState}
            successLabel="Saved"
            variant="primary"
          />
          <View style={styles.rowWrap}>
            <AppButton label="Secondary" onPress={onOpenSheet} variant="secondary" />
            <AppButton
              label="Ghost Toast"
              onPress={() =>
                showToast({
                  message: 'Nice — ₹240 logged for lunch 🍔',
                  variant: 'success',
                  actionLabel: 'Undo',
                  onAction: () => showToast({ message: 'Expense undone', variant: 'info' }),
                })
              }
              variant="ghost"
            />
            <AppButton
              errorMessage="Couldn’t reach server — tap to retry"
              label="Trigger Error"
              onPress={triggerErrorShake}
              state={errorState}
              variant="danger"
            />
          </View>
        </View>
      </Card>

      <Card>
        <Text style={[styles.sectionTitle, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold }]}>
          Chips, Category Icons & Skeletons
        </Text>
        <View style={styles.rowWrap}>
          <Chip emoji="🍔" label="Food" onPress={() => setSelectedChip('food')} selected={selectedChip === 'food'} />
          <Chip emoji="🚕" label="Transit" onPress={() => setSelectedChip('transit')} selected={selectedChip === 'transit'} />
          <Chip disabled label="Disabled" />
        </View>
        <View style={styles.categoryPreviewRow}>
          {[
            { emoji: '🍔', bg: 'rgba(251, 191, 36, 0.15)', title: 'Lunch' },
            { emoji: '⚡', bg: 'rgba(124, 92, 255, 0.15)', title: 'Utilities' },
            { emoji: '✈️', bg: 'rgba(34, 211, 238, 0.15)', title: 'Travel' },
          ].map((item) => (
            <View key={item.title} style={styles.categoryItem}>
              <View style={[styles.categoryIconBox, { backgroundColor: item.bg }]}>
                <Text style={styles.categoryEmoji}>{item.emoji}</Text>
              </View>
              <Text style={{ color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiMedium, fontSize: 12 }}>
                {item.title}
              </Text>
            </View>
          ))}
        </View>
        <View style={styles.skeletonGroup}>
          <Skeleton borderRadius={12} height={40} width={40} />
          <View style={styles.skeletonCol}>
            <Skeleton borderRadius={8} height={14} width="66%" />
            <Skeleton borderRadius={8} height={12} width="42%" />
          </View>
        </View>
      </Card>

      <Card>
        <EmptyState
          actionLabel="Open BottomSheet"
          icon={<Receipt size={24} color={theme.colors.accent} strokeWidth={1.75} />}
          message="No expenses logged yet. Say what you spent and Lumen does the rest."
          onAction={onOpenSheet}
        />
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 16 },
  stackTight: { gap: 12 },
  sectionTitle: { fontSize: 16, marginBottom: 12 },
  caption: { fontSize: 12, letterSpacing: 0.7 },
  rowWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, alignItems: 'center' },
  heroRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 16 },
  heroCol: { flex: 1, gap: 6 },
  inlineLink: { alignSelf: 'flex-start', justifyContent: 'center' },
  categoryPreviewRow: { flexDirection: 'row', gap: 16, marginTop: 14, marginBottom: 14 },
  categoryItem: { alignItems: 'center', gap: 6 },
  categoryIconBox: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  categoryEmoji: { fontSize: 20 },
  skeletonGroup: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  skeletonCol: { flex: 1, gap: 6 },
});
