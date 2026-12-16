import { useState } from 'react';
import { Plus, Target } from 'lucide-react-native';
import { StyleSheet, Text, View } from 'react-native';

import {
  AmountInput,
  AppButton,
  BottomSheet,
  Card,
  Chip,
  EmptyState,
  PressableScale,
  TextField,
} from '@/components';
import { addGoalContribution, saveGoal, useGoals } from '@/features/goals/api';
import { GoalProgressRow } from '@/features/insights/GoalProgressRow';
import { showToast } from '@/lib/toastStore';
import { formatCurrencyAmount } from '@/lib/utils/date';
import { useTheme } from '@/theme';
import type { CurrencyMeta, Goal } from '@/types/finance';

const GOAL_EMOJIS = ['🎯', '🏖️', '💻', '🛡️', '🚗'] as const;

export function GoalsCard({ currency }: { currency: CurrencyMeta }) {
  const { theme } = useTheme();
  const { goals } = useGoals();

  const [sheetOpen, setSheetOpen] = useState(false);
  const [name, setName] = useState('');
  const [emoji, setEmoji] = useState<string>('🎯');
  const [targetText, setTargetText] = useState('');

  const handleTopUp = (goal: Goal) => {
    const stepMinor = 500 * currency.minorMultiplier;
    addGoalContribution(goal, stepMinor);
    showToast({
      message: `Added ${formatCurrencyAmount(stepMinor, currency.symbol, currency.minorMultiplier)} to ${goal.name}`,
      variant: 'success',
    });
  };

  const handleCreateGoal = () => {
    const major = Number.parseFloat(targetText || '0');
    if (!name.trim() || !Number.isFinite(major) || major <= 0) {
      showToast({ message: 'Enter a goal name and positive target amount.', variant: 'danger' });
      return;
    }
    saveGoal({
      name: name.trim(),
      emoji,
      targetMinor: Math.round(major * currency.minorMultiplier),
      savedMinor: 0,
    });
    setName('');
    setTargetText('');
    setSheetOpen(false);
    showToast({ message: `Goal "${name.trim()}" added`, variant: 'success' });
  };

  return (
    <Card>
      <View style={styles.headerRow}>
        <View style={styles.titleRow}>
          <Target color={theme.colors.primary} size={16} strokeWidth={1.75} />
          <Text
            style={[
              styles.title,
              { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiBold },
            ]}
          >
            Savings Goals
          </Text>
        </View>
        <PressableScale
          accessibilityLabel="New savings goal"
          haptic="light"
          onPress={() => setSheetOpen(true)}
          style={[
            styles.addBtn,
            { borderColor: theme.colors.border, backgroundColor: theme.colors.surfaceSecondary },
          ]}
        >
          <Plus color={theme.colors.primary} size={16} strokeWidth={1.75} />
          <Text
            style={[
              styles.addText,
              { color: theme.colors.primary, fontFamily: theme.fontFamilies.uiSemiBold },
            ]}
          >
            New Goal
          </Text>
        </PressableScale>
      </View>

      {goals.length === 0 ? (
        <EmptyState
          actionLabel="Create first goal"
          icon={<Target color={theme.colors.primary} size={20} strokeWidth={1.75} />}
          message="Track an emergency fund, laptop, or trip with one-tap top-ups."
          onAction={() => setSheetOpen(true)}
        />
      ) : (
        <View style={styles.list}>
          {goals.map((g) => (
            <GoalProgressRow key={g.id} currency={currency} goal={g} onTopUp={handleTopUp} />
          ))}
        </View>
      )}

      <BottomSheet onClose={() => setSheetOpen(false)} title="New Savings Goal" visible={sheetOpen}>
        <View style={styles.emojiRow}>
          {GOAL_EMOJIS.map((item) => (
            <Chip
              key={item}
              emoji={item}
              label={item}
              onPress={() => setEmoji(item)}
              selected={emoji === item}
            />
          ))}
        </View>

        <TextField
          label="Goal name"
          onChangeText={setName}
          placeholder="Emergency buffer, MacBook, Japan trip..."
          value={name}
        />

        <AmountInput
          currencySymbol={currency.symbol}
          label="Target amount"
          onChange={setTargetText}
          value={targetText}
        />

        <AppButton label="Create Goal" onPress={handleCreateGoal} />
      </BottomSheet>
    </Card>
  );
}

const styles = StyleSheet.create({
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { fontSize: 15 },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderRadius: 999,
    minHeight: 48,
    paddingHorizontal: 14,
  },
  addText: { fontSize: 13 },
  list: { gap: 10 },
  emojiRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
});
