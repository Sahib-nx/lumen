import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Calendar, ChevronLeft, ChevronRight, Receipt, Trash2 } from 'lucide-react-native';

import {
  AppButton,
  type AppButtonState,
  Chip,
  EmptyState,
  MoodSelector,
  PressableScale,
  SyncingDot,
  TextField,
} from '@/components';
import {
  deleteTransaction,
  restoreTransaction,
  updateTransaction,
} from '@/features/transactions/api';
import { showToast } from '@/lib/toastStore';
import { fromMinorUnits, toMinorUnits } from '@/lib/utils/date';
import { useTheme } from '@/theme';
import type { Category, CurrencyMeta, ExpenseTransaction, TransactionType } from '@/types/finance';

export interface TransactionDetailPaneProps {
  transaction: ExpenseTransaction | null;
  categories: Category[];
  currency: CurrencyMeta;
  onDeleted?: () => void;
  onSaved?: () => void;
}

function TransactionDetailEditor({
  transaction,
  categories,
  currency,
  onDeleted,
  onSaved,
}: Omit<TransactionDetailPaneProps, 'transaction'> & { transaction: ExpenseTransaction }) {
  const { theme } = useTheme();
  const [amountText, setAmountText] = useState(
    String(fromMinorUnits(transaction.amount, currency.minorMultiplier))
  );
  const [type, setType] = useState<TransactionType>(transaction.type);
  const [categoryId, setCategoryId] = useState(transaction.categoryId);
  const [merchant, setMerchant] = useState(transaction.merchant);
  const [note, setNote] = useState(transaction.note);
  const [mood, setMood] = useState<string | undefined>(transaction.mood);
  const [txDate, setTxDate] = useState<Date>(() => transaction.date.toDate());
  const [saveState, setSaveState] = useState<AppButtonState>('idle');
  const [errorMessage, setErrorMessage] = useState<string | undefined>(undefined);

  const shiftDay = useCallback((delta: number) => {
    setTxDate((prev) => {
      const next = new Date(prev);
      next.setDate(next.getDate() + delta);
      return next;
    });
  }, []);

  const handleSave = useCallback(() => {
    setErrorMessage(undefined);
    const minor = toMinorUnits(amountText, currency.minorMultiplier);
    if (minor <= 0) {
      setErrorMessage('Enter an amount greater than zero.');
      setSaveState('error');
      return;
    }

    setSaveState('loading');
    updateTransaction(transaction, {
      amount: minor,
      type,
      categoryId,
      merchant,
      note,
      date: txDate,
      source: transaction.source,
      mood,
    });
    setSaveState('success');
    showToast({ message: 'Transaction updated', variant: 'success' });
    setTimeout(() => {
      setSaveState('idle');
      onSaved?.();
    }, 500);
  }, [amountText, categoryId, currency.minorMultiplier, merchant, mood, note, onSaved, transaction, txDate, type]);

  const handleDelete = useCallback(() => {
    deleteTransaction(transaction);
    showToast({
      message: `Deleted ${transaction.merchant || 'transaction'}`,
      variant: 'danger',
      actionLabel: 'Undo',
      onAction: () => restoreTransaction(transaction),
    });
    onDeleted?.();
  }, [onDeleted, transaction]);

  const activeCategory = categories.find((c) => c.id === categoryId);

  return (
    <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
      <View style={styles.headerRow}>
        <View style={[styles.iconBox, { backgroundColor: theme.colors.surfaceSecondary }]}>
          <Text style={styles.emoji}>{activeCategory?.emoji ?? '✨'}</Text>
        </View>
        <View style={styles.headerMeta}>
          <Text style={[styles.headerTitle, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.displayBold }]}>
            {merchant || activeCategory?.name || 'Transaction'}
          </Text>
          <Text style={[styles.headerSub, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular }]}>
            Source: {transaction.source}
          </Text>
        </View>
        <SyncingDot visible={transaction.hasPendingWrites} />
      </View>

      <View style={styles.typeRow}>
        <Chip label="Expense" onPress={() => setType('expense')} selected={type === 'expense'} />
        <Chip label="Income" onPress={() => setType('income')} selected={type === 'income'} />
        <View style={styles.dateStepper}>
          <PressableScale accessibilityLabel="Previous day" haptic="selection" onPress={() => shiftDay(-1)} style={styles.dateBtn}>
            <ChevronLeft size={16} color={theme.colors.textSecondary} strokeWidth={1.75} />
          </PressableScale>
          <Calendar size={14} color={theme.colors.accent} strokeWidth={1.75} />
          <Text style={[styles.dateText, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiMedium }]}>
            {txDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
          </Text>
          <PressableScale accessibilityLabel="Next day" haptic="selection" onPress={() => shiftDay(1)} style={styles.dateBtn}>
            <ChevronRight size={16} color={theme.colors.textSecondary} strokeWidth={1.75} />
          </PressableScale>
        </View>
      </View>

      <TextField
        keyboardType="numeric"
        label={`Amount (${currency.symbol})`}
        onChangeText={setAmountText}
        value={amountText}
      />
      <TextField label="Merchant" onChangeText={setMerchant} value={merchant} />
      <TextField label="Note" onChangeText={setNote} value={note} />

      {type === 'expense' ? <MoodSelector onChange={setMood} value={mood} /> : null}

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.catRow}>
        {categories.map((cat) => (
          <Chip
            key={cat.id}
            emoji={cat.emoji}
            label={cat.name}
            onPress={() => setCategoryId(cat.id)}
            selected={categoryId === cat.id}
          />
        ))}
      </ScrollView>

      <View style={styles.actions}>
        <AppButton
          errorMessage={errorMessage}
          fullWidth
          label="Save Changes"
          onPress={handleSave}
          onResetState={() => setSaveState('idle')}
          state={saveState}
          successLabel="Saved"
          variant="primary"
        />
        <AppButton
          fullWidth
          icon={<Trash2 size={16} color="#F5F7FF" strokeWidth={1.75} />}
          label="Delete Transaction"
          onPress={handleDelete}
          variant="danger"
        />
      </View>
    </ScrollView>
  );
}

export function TransactionDetailPane({ transaction, ...rest }: TransactionDetailPaneProps) {
  const { theme } = useTheme();
  if (!transaction) {
    return (
      <EmptyState
        actionLabel="Select an item"
        icon={<Receipt size={22} color={theme.colors.accent} strokeWidth={1.75} />}
        message="Tap any transaction on the left to inspect or edit its details."
        onAction={() => undefined}
      />
    );
  }
  return <TransactionDetailEditor key={transaction.id} transaction={transaction} {...rest} />;
}

const styles = StyleSheet.create({
  container: { gap: 12, paddingBottom: 12 },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 4 },
  iconBox: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  emoji: { fontSize: 20 },
  headerMeta: { flex: 1 },
  headerTitle: { fontSize: 18, letterSpacing: -0.3 },
  headerSub: { fontSize: 12 },
  typeRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  dateStepper: { marginLeft: 'auto', flexDirection: 'row', alignItems: 'center', gap: 4 },
  dateBtn: { minHeight: 48, minWidth: 36, alignItems: 'center', justifyContent: 'center' },
  dateText: { fontSize: 13 },
  catRow: { gap: 8, paddingVertical: 2 },
  actions: { gap: 10, marginTop: 6 },
});
