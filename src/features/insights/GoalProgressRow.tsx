import { useEffect } from 'react';
import { CheckCircle2 } from 'lucide-react-native';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withSpring,
} from 'react-native-reanimated';

import { PressableScale } from '@/components';
import { formatCurrencyAmount } from '@/lib/utils/date';
import { useTheme } from '@/theme';
import type { CurrencyMeta, Goal } from '@/types/finance';

export function GoalProgressRow({
  goal,
  currency,
  onTopUp,
}: {
  goal: Goal;
  currency: CurrencyMeta;
  onTopUp: (goal: Goal) => void;
}) {
  const { theme } = useTheme();
  const reducedMotion = useReducedMotion();
  const pct = goal.target > 0 ? Math.min(1, goal.saved / goal.target) : 0;
  const completed = goal.saved >= goal.target && goal.target > 0;
  const scale = useSharedValue(1);

  useEffect(() => {
    if (!completed || reducedMotion) {
      return;
    }
    scale.set(
      withSequence(
        withSpring(1.03, { damping: 14, stiffness: 260 }),
        withSpring(1, { damping: 16, stiffness: 240 })
      )
    );
  }, [completed, reducedMotion, scale]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const fmt = (minor: number) =>
    formatCurrencyAmount(minor, currency.symbol, currency.minorMultiplier);

  return (
    <Animated.View
      style={[
        styles.goalItem,
        animatedStyle,
        {
          borderColor: completed ? theme.colors.primary : theme.colors.divider,
          backgroundColor: theme.colors.surfaceSecondary,
        },
      ]}
    >
      <View style={styles.goalTop}>
        <Text
          numberOfLines={1}
          style={[
            styles.goalTitle,
            { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold },
          ]}
        >
          {goal.emoji} {goal.name}
        </Text>
        {completed ? (
          <View style={styles.doneBadge}>
            <CheckCircle2 color={theme.colors.primary} size={15} strokeWidth={1.75} />
            <Text
              style={[
                styles.doneText,
                { color: theme.colors.primary, fontFamily: theme.fontFamilies.uiBold },
              ]}
            >
              Reached
            </Text>
          </View>
        ) : (
          <PressableScale
            accessibilityLabel={`Add 500 to ${goal.name}`}
            haptic="light"
            onPress={() => onTopUp(goal)}
            style={[
              styles.topUpBtn,
              { borderColor: theme.colors.border, backgroundColor: theme.colors.surface },
            ]}
          >
            <Text
              style={[
                styles.topUpLabel,
                { color: theme.colors.primary, fontFamily: theme.fontFamilies.uiSemiBold },
              ]}
            >
              +500
            </Text>
          </PressableScale>
        )}
      </View>

      <View style={[styles.barTrack, { backgroundColor: theme.colors.divider }]}>
        <View
          style={[
            styles.barFill,
            { width: `${pct * 100}%`, backgroundColor: theme.colors.primary },
          ]}
        />
      </View>

      <Text
        style={[
          styles.goalNums,
          { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiMedium },
        ]}
      >
        {fmt(goal.saved)} of {fmt(goal.target)} ({Math.round(pct * 100)}%)
      </Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  goalItem: { borderWidth: 1, borderRadius: 12, padding: 12, gap: 8 },
  goalTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  goalTitle: { fontSize: 14, flex: 1 },
  doneBadge: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  doneText: { fontSize: 12 },
  topUpBtn: {
    borderWidth: 1,
    borderRadius: 999,
    minHeight: 48,
    paddingHorizontal: 14,
    justifyContent: 'center',
  },
  topUpLabel: { fontSize: 12, fontVariant: ['tabular-nums'] },
  barTrack: { height: 8, borderRadius: 999, overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: 999 },
  goalNums: { fontSize: 12, fontVariant: ['tabular-nums'] },
});
