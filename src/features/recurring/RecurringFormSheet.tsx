import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Landmark, Trash2, Wallet } from 'lucide-react-native';

import {
  AppButton,
  type AppButtonState,
  BottomSheet,
  Chip,
  TextField,
} from '@/components';
import {
  addRecurringItem,
  deleteRecurringItem,
  updateRecurringItem,
} from '@/features/recurring/api';
import { hapticError, hapticSuccess } from '@/lib/haptics';
import { showToast } from '@/lib/toastStore';
import { fromMinorUnits, getDayKey, toMinorUnits } from '@/lib/utils/date';
import { useTheme } from '@/theme';
import type {
  AccountType,
  Category,
  CurrencyMeta,
  RecurringFrequency,
  RecurringItem,
} from '@/types/finance';

export interface RecurringDraftSeed {
  name: string;
  amountMinor: number;
  type: 'expense' | 'income';
  categoryId: string;
  account: AccountType;
  frequency: RecurringFrequency;
  nextDueDate: Date;
}

export interface RecurringFormSheetProps {
  visible: boolean;
  onClose: () => void;
  categories: Category[];
  currency: CurrencyMeta;
  editingItem?: RecurringItem | null;
  seed?: RecurringDraftSeed | null;
  title?: string;
}

function parseIsoDay(raw: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim());
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const d = new Date(year, month, day, 12, 0, 0, 0);
  if (d.getFullYear() !== year || d.getMonth() !== month || d.getDate() !== day) {
    return null;
  }
  return d;
}

function resolveInitialDraft(
  editingItem: RecurringItem | null | undefined,
  seed: RecurringDraftSeed | null | undefined,
  categories: Category[],
  minorMultiplier: number
) {
  if (editingItem) {
    return {
      name: editingItem.name,
      amountText: String(fromMinorUnits(editingItem.amount, minorMultiplier)),
      type: editingItem.type,
      categoryId: editingItem.categoryId,
      account: editingItem.account,
      frequency: editingItem.frequency,
      dueDateText: getDayKey(editingItem.nextDueDate.toDate()),
      active: editingItem.active,
    };
  }
  if (seed) {
    return {
      name: seed.name,
      amountText:
        seed.amountMinor > 0 ? String(fromMinorUnits(seed.amountMinor, minorMultiplier)) : '',
      type: seed.type,
      categoryId: seed.categoryId,
      account: seed.account,
      frequency: seed.frequency,
      dueDateText: getDayKey(seed.nextDueDate),
      active: true,
    };
  }
  const defaultCat = categories.find((c) => c.id === 'bills')?.id ?? categories[0]?.id ?? 'bills';
  return {
    name: '',
    amountText: '',
    type: 'expense' as const,
    categoryId: defaultCat,
    account: 'bank' as const,
    frequency: 'monthly' as const,
    dueDateText: getDayKey(new Date()),
    active: true,
  };
}

export function RecurringFormSheet({
  visible,
  onClose,
  categories,
  currency,
  editingItem,
  seed,
  title,
}: RecurringFormSheetProps) {
  const { theme } = useTheme();
  const [prevVisible, setPrevVisible] = useState(visible);
  const [prevTargetId, setPrevTargetId] = useState<string | undefined>(editingItem?.id);

  const initial = resolveInitialDraft(editingItem, seed, categories, currency.minorMultiplier);
  const [name, setName] = useState(initial.name);
  const [amountText, setAmountText] = useState(initial.amountText);
  const [type, setType] = useState<'expense' | 'income'>(initial.type);
  const [categoryId, setCategoryId] = useState(initial.categoryId);
  const [account, setAccount] = useState<AccountType>(initial.account);
  const [frequency, setFrequency] = useState<RecurringFrequency>(initial.frequency);
  const [dueDateText, setDueDateText] = useState(initial.dueDateText);
  const [active, setActive] = useState(initial.active);
  const [saveState, setSaveState] = useState<AppButtonState>('idle');
  const [errorMsg, setErrorMsg] = useState<string | undefined>(undefined);

  if (visible !== prevVisible || (visible && editingItem?.id !== prevTargetId)) {
    setPrevVisible(visible);
    setPrevTargetId(editingItem?.id);
    if (visible) {
      const reset = resolveInitialDraft(editingItem, seed, categories, currency.minorMultiplier);
      setName(reset.name);
      setAmountText(reset.amountText);
      setType(reset.type);
      setCategoryId(reset.categoryId);
      setAccount(reset.account);
      setFrequency(reset.frequency);
      setDueDateText(reset.dueDateText);
      setActive(reset.active);
      setSaveState('idle');
      setErrorMsg(undefined);
    }
  }

  const handleSelectType = useCallback(
    (nextType: 'expense' | 'income') => {
      setType(nextType);
      if (nextType === 'income') {
        const incomeCat = categories.find((c) => c.id === 'income');
        if (incomeCat) setCategoryId(incomeCat.id);
      } else if (categoryId === 'income') {
        const billCat = categories.find((c) => c.id === 'bills')?.id ?? 'other';
        setCategoryId(billCat);
      }
    },
    [categories, categoryId]
  );

  const handleSave = useCallback(() => {
    setErrorMsg(undefined);
    const trimmedName = name.trim();
    if (!trimmedName) {
      void hapticError();
      setErrorMsg('Enter a bill or income name.');
      setSaveState('error');
      return;
    }

    const amountMinor = toMinorUnits(amountText, currency.minorMultiplier);
    if (amountMinor <= 0) {
      void hapticError();
      setErrorMsg('Enter an amount greater than zero.');
      setSaveState('error');
      return;
    }

    const parsedDate = parseIsoDay(dueDateText);
    if (!parsedDate) {
      void hapticError();
      setErrorMsg('Use YYYY-MM-DD format for next due date.');
      setSaveState('error');
      return;
    }

    setSaveState('loading');
    const payload = {
      name: trimmedName,
      amount: amountMinor,
      type,
      categoryId,
      account,
      frequency,
      nextDueDate: parsedDate,
      active,
    };

    if (editingItem) {
      updateRecurringItem(editingItem.id, payload, currency.code);
      showToast({ message: `Updated ${trimmedName}`, variant: 'success' });
    } else {
      addRecurringItem(payload, currency.code);
      showToast({
        message: `Added ${trimmedName} · reminder set 1 day before due date`,
        variant: 'success',
      });
    }

    setSaveState('success');
    void hapticSuccess();
    setTimeout(() => {
      setSaveState('idle');
      onClose();
    }, 350);
  }, [
    account,
    active,
    amountText,
    categoryId,
    currency.code,
    currency.minorMultiplier,
    dueDateText,
    editingItem,
    frequency,
    name,
    onClose,
    type,
  ]);

  const handleDelete = useCallback(() => {
    if (!editingItem) return;
    deleteRecurringItem(editingItem.id);
    showToast({ message: `Deleted ${editingItem.name}`, variant: 'info' });
    onClose();
  }, [editingItem, onClose]);

  const sheetTitle =
    title ?? (editingItem ? 'Edit Recurring Item' : seed ? 'Confirm Recurring Bill' : 'Add Recurring Item');

  return (
    <BottomSheet onClose={onClose} title={sheetTitle} visible={visible}>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        style={styles.maxHeight}
      >
        <View style={styles.chipRow}>
          <Chip label="Bill / Expense" onPress={() => handleSelectType('expense')} selected={type === 'expense'} />
          <Chip label="Income" onPress={() => handleSelectType('income')} selected={type === 'income'} />
        </View>

        <TextField label="Name" onChangeText={setName} placeholder="e.g. House Rent, Salary" value={name} />

        <TextField
          keyboardType="decimal-pad"
          label={`Amount (${currency.symbol})`}
          onChangeText={setAmountText}
          placeholder="0"
          value={amountText}
        />

        <View style={styles.section}>
          <Text style={[styles.label, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiMedium }]}>
            {type === 'income' ? 'Received in' : 'Paid from'}
          </Text>
          <View style={styles.chipRow}>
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
          </View>
        </View>

        <View style={styles.section}>
          <Text style={[styles.label, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiMedium }]}>
            Frequency
          </Text>
          <View style={styles.chipRow}>
            {(['weekly', 'monthly', 'yearly'] as const).map((freq) => (
              <Chip
                key={freq}
                label={freq === 'weekly' ? 'Weekly' : freq === 'monthly' ? 'Monthly' : 'Yearly'}
                onPress={() => setFrequency(freq)}
                selected={frequency === freq}
              />
            ))}
          </View>
        </View>

        <TextField
          helperText="Format: YYYY-MM-DD (e.g. 2026-12-31)"
          label="Next due date"
          onChangeText={setDueDateText}
          placeholder="YYYY-MM-DD"
          value={dueDateText}
        />

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.catScroll}>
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

        {editingItem ? (
          <View style={styles.chipRow}>
            <Chip label="Active" onPress={() => setActive(true)} selected={active} />
            <Chip label="Paused" onPress={() => setActive(false)} selected={!active} />
          </View>
        ) : null}

        <View style={styles.actions}>
          <AppButton
            errorMessage={errorMsg}
            fullWidth
            label={editingItem ? 'Save Changes' : seed ? 'Confirm & Add' : 'Save Recurring'}
            onPress={handleSave}
            onResetState={() => setSaveState('idle')}
            state={saveState}
            successLabel="Saved"
            variant="primary"
          />
          {editingItem ? (
            <AppButton
              fullWidth
              icon={<Trash2 size={16} color="#F5F7FF" strokeWidth={1.75} />}
              label="Delete Recurring Item"
              onPress={handleDelete}
              variant="danger"
            />
          ) : null}
        </View>
      </ScrollView>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  maxHeight: { maxHeight: 580 },
  content: { gap: 12, paddingBottom: 10 },
  section: { gap: 6 },
  label: { fontSize: 12 },
  chipRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  catScroll: { gap: 8, paddingVertical: 2 },
  actions: { gap: 10, marginTop: 4 },
});
