import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Calendar, ChevronLeft, ChevronRight, Landmark, Wallet } from 'lucide-react-native';

import {
  AmountInput,
  AppButton,
  type AppButtonState,
  BottomSheet,
  Chip,
  MoodSelector,
  PressableScale,
  TextField,
} from '@/components';
import { addTransaction } from '@/features/transactions/api';
import { showToast } from '@/lib/toastStore';
import { toMinorUnits } from '@/lib/utils/date';
import { useTheme } from '@/theme';
import type { AccountType, Category, CurrencyMeta, TransactionType } from '@/types/finance';

export interface QuickAddSheetProps {
  visible: boolean;
  onClose: () => void;
  categories: Category[];
  currency: CurrencyMeta;
  initialType?: TransactionType;
}

export function QuickAddSheet({
  visible,
  onClose,
  categories,
  currency,
  initialType = 'expense',
}: QuickAddSheetProps) {
  const { theme } = useTheme();
  const [prevVisible, setPrevVisible] = useState(visible);
  const [type, setType] = useState<TransactionType>(initialType);
  const [account, setAccount] = useState<AccountType>('bank');
  const [amountText, setAmountText] = useState('');
  const [categoryId, setCategoryId] = useState('food');
  const [note, setNote] = useState('');
  const [mood, setMood] = useState<string | undefined>(undefined);
  const [dayOffset, setDayOffset] = useState(0);
  const [saveState, setSaveState] = useState<AppButtonState>('idle');
  const [errorMessage, setErrorMessage] = useState<string | undefined>(undefined);
  const savingLockRef = useRef(false);

  if (visible !== prevVisible) {
    setPrevVisible(visible);
    if (visible) {
      setType(initialType);
      setAccount('bank');
      setErrorMessage(undefined);
      setSaveState('idle');
    }
  }

  useEffect(() => {
    if (visible) {
      savingLockRef.current = false;
    }
  }, [visible]);

  const effectiveCategoryId = useMemo(() => {
    if (categories.some((c) => c.id === categoryId)) {
      return categoryId;
    }
    return categories.find((c) => c.id === 'food')?.id ?? categories[0]?.id ?? 'other';
  }, [categories, categoryId]);

  const handleSelectType = useCallback(
    (nextType: TransactionType) => {
      setType(nextType);
      if (nextType === 'income') {
        const incomeCat = categories.find((c) => c.id === 'income');
        if (incomeCat) {
          setCategoryId(incomeCat.id);
        }
      } else if (nextType === 'expense' && effectiveCategoryId === 'income') {
        const fallback = categories.find((c) => c.id !== 'income')?.id ?? 'food';
        setCategoryId(fallback);
      }
    },
    [categories, effectiveCategoryId]
  );

  const selectedDate = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() + dayOffset);
    return d;
  }, [dayOffset]);

  const dateLabel =
    dayOffset === 0
      ? 'Today'
      : dayOffset === -1
        ? 'Yesterday'
        : selectedDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

  const handleSave = useCallback(async () => {
    if (savingLockRef.current) return;
    setErrorMessage(undefined);
    const amountMinor = toMinorUnits(amountText, currency.minorMultiplier);
    if (amountMinor <= 0) {
      setErrorMessage('Tap an amount above zero first.');
      setSaveState('error');
      return;
    }

    savingLockRef.current = true;
    setSaveState('loading');
    const selectedCategory = categories.find((c) => c.id === effectiveCategoryId);
    const trimmedNote = note.trim();
    const transferTitle = account === 'bank' ? 'Bank → Cash' : 'Cash → Bank';

    try {
      const { status } = await addTransaction({
        amount: amountMinor,
        type,
        account,
        categoryId: type === 'transfer' ? 'transfer' : effectiveCategoryId,
        merchant:
          trimmedNote.length > 0
            ? trimmedNote
            : type === 'transfer'
              ? transferTitle
              : (selectedCategory?.name ?? 'Expense'),
        note: trimmedNote,
        date: selectedDate,
        source: 'manual',
        mood: type === 'expense' ? mood : undefined,
      });

      setSaveState('success');
      const baseMessage =
        type === 'transfer'
          ? `Moved ${currency.symbol}${amountText} (${transferTitle}) 🔁`
          : `Nice — ${currency.symbol}${amountText} ${
              type === 'income' ? 'income added' : `logged for ${selectedCategory?.name ?? 'expense'}`
            } ${selectedCategory?.emoji ?? '✨'}`;
      showToast({
        message:
          status === 'queued'
            ? `Queued offline — ${currency.symbol}${amountText} will sync when online`
            : baseMessage,
        variant: status === 'queued' ? 'info' : 'success',
      });

      setTimeout(() => {
        savingLockRef.current = false;
        setAmountText('');
        setNote('');
        setMood(undefined);
        setAccount('bank');
        setDayOffset(0);
        setSaveState('idle');
        onClose();
      }, 550);
    } catch (error: unknown) {
      savingLockRef.current = false;
      setSaveState('error');
      setErrorMessage(
        error instanceof Error ? error.message : 'Could not save transaction. Please try again.'
      );
    }
  }, [
    account,
    amountText,
    categories,
    currency.minorMultiplier,
    currency.symbol,
    effectiveCategoryId,
    mood,
    note,
    onClose,
    selectedDate,
    type,
  ]);

  const amountLabel =
    type === 'transfer'
      ? 'Transfer amount'
      : type === 'income'
        ? 'Income amount'
        : 'Expense amount';
  const submitLabel =
    type === 'transfer' ? 'Move Money' : type === 'income' ? 'Save Income' : 'Save Expense';

  return (
    <BottomSheet onClose={onClose} title="Quick Add" visible={visible}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        style={styles.scrollMax}
      >
        <View style={styles.typeRow}>
          <Chip label="Expense" onPress={() => handleSelectType('expense')} selected={type === 'expense'} />
          <Chip label="Income" onPress={() => handleSelectType('income')} selected={type === 'income'} />
          <Chip label="Move money" onPress={() => handleSelectType('transfer')} selected={type === 'transfer'} />
          <View style={styles.dateStepper}>
            <PressableScale
              accessibilityLabel="Previous day"
              haptic="selection"
              onPress={() => setDayOffset((prev) => prev - 1)}
              style={styles.dateIconBtn}
            >
              <ChevronLeft size={16} color={theme.colors.textSecondary} strokeWidth={1.75} />
            </PressableScale>
            <Calendar size={14} color={theme.colors.accent} strokeWidth={1.75} />
            <Text style={[styles.dateText, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiMedium }]}>
              {dateLabel}
            </Text>
            <PressableScale
              accessibilityLabel="Next day"
              disabled={dayOffset >= 0}
              haptic="selection"
              onPress={() => setDayOffset((prev) => Math.min(0, prev + 1))}
              style={styles.dateIconBtn}
            >
              <ChevronRight size={16} color={theme.colors.textSecondary} strokeWidth={1.75} />
            </PressableScale>
          </View>
        </View>

        <AmountInput
          currencySymbol={currency.symbol}
          label={amountLabel}
          onChange={setAmountText}
          value={amountText}
        />

        <View style={styles.accountSection}>
          <Text
            style={[
              styles.accountLabel,
              { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiMedium },
            ]}
          >
            {type === 'transfer' ? 'Direction' : type === 'income' ? 'Received in' : 'Paid from'}
          </Text>
          <View style={styles.accountRow}>
            {type === 'transfer' ? (
              <>
                <Chip
                  label="Bank → Cash"
                  onPress={() => setAccount('bank')}
                  selected={account === 'bank'}
                />
                <Chip
                  label="Cash → Bank"
                  onPress={() => setAccount('cash')}
                  selected={account === 'cash'}
                />
              </>
            ) : (
              <>
                <Chip
                  icon={<Landmark size={14} color={account === 'bank' ? theme.colors.primary : theme.colors.textSecondary} strokeWidth={1.75} />}
                  label="Bank (UPI / Card)"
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

        {type !== 'transfer' ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.catScroll}>
            {categories.map((cat) => (
              <Chip
                key={cat.id}
                emoji={cat.emoji}
                label={cat.name}
                onPress={() => setCategoryId(cat.id)}
                selected={effectiveCategoryId === cat.id}
              />
            ))}
          </ScrollView>
        ) : null}

        <TextField
          label={type === 'transfer' ? 'Note (optional)' : 'Merchant or note (optional)'}
          onChangeText={setNote}
          value={note}
        />

        {type === 'expense' ? <MoodSelector onChange={setMood} value={mood} /> : null}

        <AppButton
          errorMessage={errorMessage}
          fullWidth
          label={submitLabel}
          onPress={handleSave}
          onResetState={() => setSaveState('idle')}
          state={saveState}
          successLabel="Saved"
          variant="primary"
        />
      </ScrollView>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  scrollMax: { maxHeight: 590 },
  scrollContent: { gap: 14, paddingBottom: 8 },
  typeRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  dateStepper: { marginLeft: 'auto', flexDirection: 'row', alignItems: 'center', gap: 4 },
  dateIconBtn: { minHeight: 48, minWidth: 36, alignItems: 'center', justifyContent: 'center' },
  dateText: { fontSize: 13 },
  accountSection: { gap: 6 },
  accountLabel: { fontSize: 12 },
  accountRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  catScroll: { gap: 8, paddingVertical: 2 },
});
