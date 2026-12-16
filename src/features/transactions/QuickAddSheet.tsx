import { useCallback, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react-native';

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
import type { Category, CurrencyMeta, TransactionType } from '@/types/finance';

export interface QuickAddSheetProps {
  visible: boolean;
  onClose: () => void;
  categories: Category[];
  currency: CurrencyMeta;
}

export function QuickAddSheet({ visible, onClose, categories, currency }: QuickAddSheetProps) {
  const { theme } = useTheme();
  const [type, setType] = useState<TransactionType>('expense');
  const [amountText, setAmountText] = useState('');
  const [categoryId, setCategoryId] = useState('food');
  const [note, setNote] = useState('');
  const [mood, setMood] = useState<string | undefined>(undefined);
  const [dayOffset, setDayOffset] = useState(0);
  const [saveState, setSaveState] = useState<AppButtonState>('idle');
  const [errorMessage, setErrorMessage] = useState<string | undefined>(undefined);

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
      } else if (effectiveCategoryId === 'income') {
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

  const handleSave = useCallback(() => {
    setErrorMessage(undefined);
    const amountMinor = toMinorUnits(amountText, currency.minorMultiplier);
    if (amountMinor <= 0) {
      setErrorMessage('Tap an amount above zero first.');
      setSaveState('error');
      return;
    }

    setSaveState('loading');
    const selectedCategory = categories.find((c) => c.id === effectiveCategoryId);
    const trimmedNote = note.trim();

    addTransaction({
      amount: amountMinor,
      type,
      categoryId: effectiveCategoryId,
      merchant: trimmedNote.length > 0 ? trimmedNote : (selectedCategory?.name ?? 'Expense'),
      note: trimmedNote,
      date: selectedDate,
      source: 'manual',
      mood,
    });

    setSaveState('success');
    const verb = type === 'income' ? 'income added' : `logged for ${selectedCategory?.name ?? 'expense'}`;
    showToast({
      message: `Nice — ${currency.symbol}${amountText} ${verb} ${selectedCategory?.emoji ?? '✨'}`,
      variant: 'success',
    });

    setTimeout(() => {
      setAmountText('');
      setNote('');
      setMood(undefined);
      setDayOffset(0);
      setSaveState('idle');
      onClose();
    }, 550);
  }, [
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
          label={type === 'income' ? 'Income amount' : 'Expense amount'}
          onChange={setAmountText}
          value={amountText}
        />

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

        <TextField label="Merchant or note (optional)" onChangeText={setNote} value={note} />

        {type === 'expense' ? <MoodSelector onChange={setMood} value={mood} /> : null}

        <AppButton
          errorMessage={errorMessage}
          fullWidth
          label={type === 'income' ? 'Save Income' : 'Save Expense'}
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
  scrollMax: { maxHeight: 560 },
  scrollContent: { gap: 14, paddingBottom: 8 },
  typeRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  dateStepper: { marginLeft: 'auto', flexDirection: 'row', alignItems: 'center', gap: 4 },
  dateIconBtn: { minHeight: 48, minWidth: 36, alignItems: 'center', justifyContent: 'center' },
  dateText: { fontSize: 13 },
  catScroll: { gap: 8, paddingVertical: 2 },
});
