import { useCallback, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Calendar, ChevronLeft, ChevronRight, Landmark, Receipt, Trash2, Wallet } from 'lucide-react-native';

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
import type {
  AccountType,
  Category,
  CurrencyMeta,
  ExpenseTransaction,
  TransactionType,
} from '@/types/finance';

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
  const [account, setAccount] = useState<AccountType>(
    transaction.account === 'cash' ? 'cash' : 'bank'
  );
  const [categoryId, setCategoryId] = useState(transaction.categoryId);
  const [merchant, setMerchant] = useState(transaction.merchant);
  const [note, setNote] = useState(transaction.note);
  const [mood, setMood] = useState<string | undefined>(transaction.mood);
  const [txDate, setTxDate] = useState<Date>(() => transaction.date.toDate());
  const [saveState, setSaveState] = useState<AppButtonState>('idle');
  const [errorMessage, setErrorMessage] = useState<string | undefined>(undefined);
  const savingLockRef = useRef(false);

  const shiftDay = useCallback((delta: number) => {
    setTxDate((prev) => {
      const next = new Date(prev);
      next.setDate(next.getDate() + delta);
      return next;
    });
  }, []);

  const handleSave = useCallback(async () => {
    if (savingLockRef.current) return;
    setErrorMessage(undefined);
    const minor = toMinorUnits(amountText, currency.minorMultiplier);
    if (minor <= 0) {
      setErrorMessage('Enter an amount greater than zero.');
      setSaveState('error');
      return;
    }

    savingLockRef.current = true;
    setSaveState('loading');
    try {
      const status = await updateTransaction(transaction, {
        amount: minor,
        type,
        account,
        categoryId: type === 'transfer' ? 'transfer' : categoryId,
        merchant:
          merchant.trim().length > 0
            ? merchant
            : type === 'transfer'
              ? account === 'bank'
                ? 'Bank → Cash'
                : 'Cash → Bank'
              : merchant,
        note,
        date: txDate,
        source: transaction.source,
        mood: type === 'expense' ? mood : undefined,
      });
      setSaveState('success');
      showToast({
        message:
          status === 'queued'
            ? 'Update queued offline — will sync when online'
            : 'Transaction updated',
        variant: status === 'queued' ? 'info' : 'success',
      });
      setTimeout(() => {
        savingLockRef.current = false;
        setSaveState('idle');
        onSaved?.();
      }, 500);
    } catch (error: unknown) {
      savingLockRef.current = false;
      setSaveState('error');
      setErrorMessage(
        error instanceof Error ? error.message : 'Could not update transaction. Please try again.'
      );
    }
  }, [account, amountText, categoryId, currency.minorMultiplier, merchant, mood, note, onSaved, transaction, txDate, type]);

  const handleDelete = useCallback(async () => {
    try {
      const status = await deleteTransaction(transaction);
      showToast({
        message:
          status === 'queued'
            ? `Queued delete for ${transaction.merchant || 'transaction'}`
            : `Deleted ${transaction.merchant || 'transaction'}`,
        variant: status === 'queued' ? 'info' : 'danger',
        actionLabel: 'Undo',
        onAction: () => {
          void restoreTransaction(transaction).catch((err: unknown) => {
            showToast({
              message: err instanceof Error ? err.message : 'Could not restore transaction.',
              variant: 'danger',
            });
          });
        },
      });
      onDeleted?.();
    } catch (error: unknown) {
      showToast({
        message:
          error instanceof Error ? error.message : 'Could not delete transaction. Please try again.',
        variant: 'danger',
      });
    }
  }, [onDeleted, transaction]);

  const activeCategory = categories.find((c) => c.id === categoryId);

  return (
    <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
      <View style={styles.headerRow}>
        <View style={[styles.iconBox, { backgroundColor: theme.colors.surfaceSecondary }]}>
          <Text style={styles.emoji}>{type === 'transfer' ? '🔁' : (activeCategory?.emoji ?? '✨')}</Text>
        </View>
        <View style={styles.headerMeta}>
          <Text style={[styles.headerTitle, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.displayBold }]}>
            {type === 'transfer'
              ? merchant || (account === 'bank' ? 'Bank → Cash' : 'Cash → Bank')
              : merchant || activeCategory?.name || 'Transaction'}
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
        <Chip label="Move money" onPress={() => setType('transfer')} selected={type === 'transfer'} />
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

      <View style={styles.accountSection}>
        <Text style={[styles.accountLabel, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiMedium }]}>
          {type === 'transfer' ? 'Direction' : type === 'income' ? 'Received in' : 'Paid from'}
        </Text>
        <View style={styles.typeRow}>
          {type === 'transfer' ? (
            <>
              <Chip label="Bank → Cash" onPress={() => setAccount('bank')} selected={account === 'bank'} />
              <Chip label="Cash → Bank" onPress={() => setAccount('cash')} selected={account === 'cash'} />
            </>
          ) : (
            <>
              <Chip
                icon={<Landmark size={14} color={account === 'bank' ? theme.colors.primary : theme.colors.textSecondary} strokeWidth={1.75} />}
                label="Bank"
                onPress={() => setAccount('bank')}
                selected={account === 'bank'}
              />
              <Chip
                icon={<Wallet size={14} color={account === 'cash' ? theme.colors.primary : theme.colors.textSecondary} strokeWidth={1.75} />}
                label="Cash"
                onPress={() => setAccount('cash')}
                selected={account === 'cash'}
              />
            </>
          )}
        </View>
      </View>

      <TextField
        keyboardType="numeric"
        label={`Amount (${currency.symbol})`}
        onChangeText={setAmountText}
        value={amountText}
      />
      <TextField
        label={type === 'transfer' ? 'Label' : 'Merchant'}
        onChangeText={setMerchant}
        value={merchant}
      />
      <TextField label="Note" onChangeText={setNote} value={note} />

      {type === 'expense' ? <MoodSelector onChange={setMood} value={mood} /> : null}

      {type !== 'transfer' ? (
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
      ) : null}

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
  accountSection: { gap: 6 },
  accountLabel: { fontSize: 12 },
  dateStepper: { marginLeft: 'auto', flexDirection: 'row', alignItems: 'center', gap: 4 },
  dateBtn: { minHeight: 48, minWidth: 36, alignItems: 'center', justifyContent: 'center' },
  dateText: { fontSize: 13 },
  catRow: { gap: 8, paddingVertical: 2 },
  actions: { gap: 10, marginTop: 6 },
});
