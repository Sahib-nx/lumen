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
import { formatCurrencyAmount } from '@/lib/utils/date';
import { useTheme } from '@/theme';
import type { Category, CurrencyMeta, ExpenseTransaction } from '@/types/finance';

export interface TransactionRowProps {
  transaction: ExpenseTransaction;
  category?: Category;
  currency: CurrencyMeta;
  selected?: boolean;
  showDivider?: boolean;
  onPress: (tx: ExpenseTransaction) => void;
  onDelete?: (tx: ExpenseTransaction) => void;
}

const SWIPE_DELETE_THRESHOLD = -86;

function TransactionRowComponent({
  transaction,
  category,
  currency,
  selected = false,
  showDivider = true,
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
  const isTransfer = transaction.type === 'transfer';
  const account = transaction.account === 'cash' ? 'cash' : 'bank';
  const amountPrefix = isTransfer ? '' : isIncome ? '+' : '-';
  const formattedAmount = formatCurrencyAmount(
    transaction.amount,
    currency.symbol,
    currency.minorMultiplier
  );

  const emoji = isTransfer ? '🔁' : (category?.emoji ?? (isIncome ? '💼' : '✨'));
  const transferDirection = account === 'bank' ? 'Bank → Cash' : 'Cash → Bank';
  const titleText =
    transaction.merchant.length > 0
      ? transaction.merchant
      : isTransfer
        ? transferDirection
        : (category?.name ?? (isIncome ? 'Income' : 'Expense'));
  const timeText = transaction.date
    .toDate()
    .toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const accountLabel = account === 'cash' ? 'Cash' : 'Bank';
  const subtitleLead = isTransfer
    ? `Move money · ${transferDirection}`
    : `${category?.name ?? 'General'} · ${accountLabel}`;
  const subtitleText =
    transaction.note.length > 0 ? `${subtitleLead} · ${transaction.note}` : `${subtitleLead} · ${timeText}`;

  const rowCard = (
    <PressableScale
      accessibilityLabel={`${titleText}, ${amountPrefix}${formattedAmount}, ${subtitleText}`}
      accessibilityRole="button"
      haptic="light"
      onPress={handlePress}
      style={[
        styles.rowCard,
        {
          backgroundColor: selected ? theme.colors.primarySoft : theme.colors.surface,
          borderBottomColor: showDivider ? theme.colors.divider : 'transparent',
          borderBottomWidth: showDivider ? 1 : 0,
        },
      ]}
    >
      <View style={[styles.iconTile, { backgroundColor: theme.colors.surfaceSecondary }]}>
        <Text style={styles.emoji}>{emoji}</Text>
      </View>

      <View style={styles.metaCol}>
        <View style={styles.titleRow}>
          <Text
            maxFontSizeMultiplier={2}
            numberOfLines={1}
            style={[
              styles.title,
              { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold },
            ]}
          >
            {titleText}
          </Text>
          {transaction.hasPendingWrites ? (
            <View style={[styles.pendingDot, { backgroundColor: theme.colors.primary }]} />
          ) : null}
        </View>
        <Text
          maxFontSizeMultiplier={2}
          numberOfLines={1}
          style={[
            styles.subtitle,
            { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
          ]}
        >
          {subtitleText}
        </Text>
      </View>

      <View style={styles.amountCol}>
        <Text
          maxFontSizeMultiplier={2}
          numberOfLines={1}
          style={[
            styles.amount,
            {
              color: isTransfer
                ? theme.colors.accent
                : isIncome
                  ? theme.colors.income
                  : theme.colors.textPrimary,
              fontFamily: theme.fontFamilies.uiBold,
            },
          ]}
        >
          {amountPrefix}
          {formattedAmount}
        </Text>
        <Text
          maxFontSizeMultiplier={2}
          numberOfLines={1}
          style={[
            styles.timeLabel,
            { color: theme.colors.textMuted, fontFamily: theme.fontFamilies.uiRegular },
          ]}
        >
          {timeText}
        </Text>
      </View>
    </PressableScale>
  );

  if (!onDelete) {
    return <View style={styles.wrapper}>{rowCard}</View>;
  }

  return (
    <View style={styles.wrapper}>
      <View
        style={[
          styles.deleteBackdrop,
          { backgroundColor: theme.colors.coralSoft, borderColor: theme.colors.coral },
        ]}
      >
        <Trash2 size={18} color={theme.colors.coral} strokeWidth={1.75} />
        <Text style={[styles.deleteText, { color: theme.colors.coral, fontFamily: theme.fontFamilies.uiSemiBold }]}>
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
  wrapper: { overflow: 'hidden' },
  deleteBackdrop: {
    ...StyleSheet.absoluteFill,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingRight: 20,
    gap: 6,
  },
  deleteText: { fontSize: 13 },
  rowCard: { minHeight: 68, paddingHorizontal: 16, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 12 },
  iconTile: { width: 40, height: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  emoji: { fontSize: 18 },
  metaCol: { flex: 1, gap: 3 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  title: { fontSize: 15, flexShrink: 1 },
  pendingDot: { width: 6, height: 6, borderRadius: 999 },
  subtitle: { fontSize: 12 },
  amountCol: { alignItems: 'flex-end', gap: 2 },
  amount: { fontSize: 15, letterSpacing: -0.2, fontVariant: ['tabular-nums'] },
  timeLabel: { fontSize: 11, fontVariant: ['tabular-nums'] },
});
