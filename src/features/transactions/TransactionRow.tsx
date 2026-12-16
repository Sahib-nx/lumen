import { memo, useCallback, useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { Trash2 } from 'lucide-react-native';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { PressableScale } from '@/components';
import { formatCurrencyAmount, hexToRgba } from '@/lib/utils/date';
import { useTheme } from '@/theme';
import type { Category, CurrencyMeta, ExpenseTransaction } from '@/types/finance';

export interface TransactionRowProps {
  transaction: ExpenseTransaction;
  category?: Category;
  currency: CurrencyMeta;
  selected?: boolean;
  onPress: (tx: ExpenseTransaction) => void;
  onDelete?: (tx: ExpenseTransaction) => void;
}

const SWIPE_DELETE_THRESHOLD = -86;

function TransactionRowComponent({
  transaction,
  category,
  currency,
  selected = false,
  onPress,
  onDelete,
}: TransactionRowProps) {
  const { theme } = useTheme();
  const reducedMotion = useReducedMotion();
  const translateX = useSharedValue(0);

  const handlePress = useCallback(() => {
    onPress(transaction);
  }, [onPress, transaction]);

  const handleDelete = useCallback(() => {
    onDelete?.(transaction);
  }, [onDelete, transaction]);

  const panGesture = useMemo(
    () =>
      Gesture.Pan()
        .enabled(Boolean(onDelete))
        .activeOffsetX([-18, 18])
        .failOffsetY([-10, 10])
        .onUpdate((event) => {
          if (event.translationX < 0) {
            translateX.set(Math.max(-130, event.translationX));
          } else {
            translateX.set(0);
          }
        })
        .onEnd((event) => {
          if (event.translationX <= SWIPE_DELETE_THRESHOLD || event.velocityX < -750) {
            if (reducedMotion) {
              translateX.set(0);
              runOnJS(handleDelete)();
              return;
            }
            translateX.set(
              withTiming(-240, { duration: 160 }, (finished) => {
                if (finished) {
                  translateX.set(0);
                  runOnJS(handleDelete)();
                }
              })
            );
          } else {
            translateX.set(withSpring(0, { damping: 20, stiffness: 320 }));
          }
        }),
    [handleDelete, onDelete, reducedMotion, translateX]
  );

  const rowAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: translateX.value }],
  }));

  const isIncome = transaction.type === 'income';
  const amountPrefix = isIncome ? '+' : '-';
  const formattedAmount = formatCurrencyAmount(
    transaction.amount,
    currency.symbol,
    currency.minorMultiplier
  );

  const emoji = category?.emoji ?? (isIncome ? '💼' : '✨');
  const iconBg = hexToRgba(category?.color ?? '#7C5CFF', 0.15);
  const titleText =
    transaction.merchant.length > 0
      ? transaction.merchant
      : (category?.name ?? (isIncome ? 'Income' : 'Expense'));
  const timeText = transaction.date
    .toDate()
    .toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const subtitleText =
    transaction.note.length > 0 ? `${transaction.note} · ${timeText}` : `${category?.name ?? 'General'} · ${timeText}`;

  const rowCard = (
    <PressableScale
      accessibilityRole="button"
      haptic="light"
      onPress={handlePress}
      style={[
        styles.rowCard,
        {
          backgroundColor: selected ? theme.colors.glassElevated : theme.colors.glass,
          borderColor: selected ? theme.colors.primary : theme.colors.glassBorder,
          borderRadius: theme.radius.button,
        },
      ]}
    >
      <View style={[styles.iconTile, { backgroundColor: iconBg }]}>
        <Text style={styles.emoji}>{emoji}</Text>
      </View>

      <View style={styles.metaCol}>
        <View style={styles.titleRow}>
          <Text
            numberOfLines={1}
            style={[
              styles.title,
              { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold },
            ]}
          >
            {titleText}
          </Text>
          {transaction.hasPendingWrites ? (
            <View style={[styles.pendingDot, { backgroundColor: theme.colors.accent }]} />
          ) : null}
        </View>
        <Text
          numberOfLines={1}
          style={[
            styles.subtitle,
            { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
          ]}
        >
          {subtitleText}
        </Text>
      </View>

      <Text
        numberOfLines={1}
        style={[
          styles.amount,
          {
            color: isIncome ? theme.colors.success : theme.colors.textPrimary,
            fontFamily: theme.fontFamilies.displayBold,
          },
        ]}
      >
        {amountPrefix}
        {formattedAmount}
      </Text>
    </PressableScale>
  );

  if (!onDelete) {
    return <View style={styles.wrapper}>{rowCard}</View>;
  }

  return (
    <View style={styles.wrapper}>
      <View style={[styles.deleteBackdrop, { borderRadius: theme.radius.button }]}>
        <Trash2 size={18} color="#F87171" strokeWidth={1.75} />
        <Text style={[styles.deleteText, { fontFamily: theme.fontFamilies.uiSemiBold }]}>
          Delete
        </Text>
      </View>
      <GestureDetector gesture={panGesture}>
        <Animated.View style={rowAnimatedStyle}>{rowCard}</Animated.View>
      </GestureDetector>
    </View>
  );
}

export const TransactionRow = memo(TransactionRowComponent);

const styles = StyleSheet.create({
  wrapper: { marginBottom: 8, overflow: 'hidden' },
  deleteBackdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(248, 113, 113, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(248, 113, 113, 0.32)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingRight: 20,
    gap: 6,
  },
  deleteText: { color: '#F87171', fontSize: 13 },
  rowCard: { minHeight: 68, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 12 },
  iconTile: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  emoji: { fontSize: 19 },
  metaCol: { flex: 1, gap: 3 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  title: { fontSize: 15, flexShrink: 1 },
  pendingDot: { width: 6, height: 6, borderRadius: 999 },
  subtitle: { fontSize: 12 },
  amount: { fontSize: 16, letterSpacing: -0.4, fontVariant: ['tabular-nums'] },
});
