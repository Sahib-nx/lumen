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
  addDebt,
  deleteDebt,
  restoreDebt,
  updateDebt,
} from '@/features/debts/api';
import { hapticError, hapticSuccess } from '@/lib/haptics';
import { showToast } from '@/lib/toastStore';
import { fromMinorUnits, getDayKey, toMinorUnits } from '@/lib/utils/date';
import { useTheme } from '@/theme';
import type { AccountType, CurrencyMeta, DebtDirection, DebtEntry } from '@/types/finance';

export interface DebtFormSheetProps {
  visible: boolean;
  onClose: () => void;
  currency: CurrencyMeta;
  editingDebt?: DebtEntry | null;
}

function parseIsoDate(raw: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const d = new Date(year, month, day, 12, 0, 0, 0);
  if (d.getFullYear() !== year || d.getMonth() !== month || d.getDate() !== day) {
    return null;
  }
  return d;
}

export function DebtFormSheet({
  visible,
  onClose,
  currency,
  editingDebt,
}: DebtFormSheetProps) {
  const { theme } = useTheme();
  const [prevVisible, setPrevVisible] = useState(visible);
  const [prevDebtId, setPrevDebtId] = useState<string | undefined>(editingDebt?.id);

  const [direction, setDirection] = useState<DebtDirection>(() => editingDebt?.direction ?? 'theyOwe');
  const [person, setPerson] = useState(() => editingDebt?.person ?? '');
  const [amountText, setAmountText] = useState(() =>
    editingDebt ? String(fromMinorUnits(editingDebt.amount, currency.minorMultiplier)) : ''
  );
  const [account, setAccount] = useState<AccountType>(() => editingDebt?.account ?? 'bank');
  const [dateText, setDateText] = useState(() =>
    editingDebt ? getDayKey(editingDebt.date.toDate()) : getDayKey(new Date())
  );
  const [note, setNote] = useState(() => editingDebt?.note ?? '');
  const [skipBalanceChange, setSkipBalanceChange] = useState(
    () => editingDebt?.skipBalanceChange === true
  );
  const [saveState, setSaveState] = useState<AppButtonState>('idle');
  const [errorMsg, setErrorMsg] = useState<string | undefined>(undefined);

  if (visible !== prevVisible || (visible && editingDebt?.id !== prevDebtId)) {
    setPrevVisible(visible);
    setPrevDebtId(editingDebt?.id);
    if (visible) {
      setDirection(editingDebt?.direction ?? 'theyOwe');
      setPerson(editingDebt?.person ?? '');
      setAmountText(
        editingDebt ? String(fromMinorUnits(editingDebt.amount, currency.minorMultiplier)) : ''
      );
      setAccount(editingDebt?.account ?? 'bank');
      setDateText(editingDebt ? getDayKey(editingDebt.date.toDate()) : getDayKey(new Date()));
      setNote(editingDebt?.note ?? '');
      setSkipBalanceChange(editingDebt?.skipBalanceChange === true);
      setSaveState('idle');
      setErrorMsg(undefined);
    }
  }

  const handleSave = useCallback(() => {
    setErrorMsg(undefined);
    const trimmedPerson = person.trim();
    if (!trimmedPerson) {
      void hapticError();
      setErrorMsg('Enter the person’s name.');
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

    const parsedDate = parseIsoDate(dateText);
    if (!parsedDate) {
      void hapticError();
      setErrorMsg('Enter the date as YYYY-MM-DD.');
      setSaveState('error');
      return;
    }

    setSaveState('loading');
    const payload = {
      person: trimmedPerson,
      amount: amountMinor,
      direction,
      account,
      date: parsedDate,
      note: note.trim(),
      skipBalanceChange,
    };

    if (editingDebt) {
      updateDebt(editingDebt, payload);
      showToast({ message: `Updated entry for ${trimmedPerson}`, variant: 'success' });
    } else {
      addDebt(payload);
      showToast({
        message:
          direction === 'theyOwe'
            ? `Logged ${currency.symbol}${amountText} lent to ${trimmedPerson}`
            : `Logged ${currency.symbol}${amountText} borrowed from ${trimmedPerson}`,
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
    amountText,
    currency.minorMultiplier,
    currency.symbol,
    dateText,
    direction,
    editingDebt,
    note,
    onClose,
    person,
    skipBalanceChange,
  ]);

  const handleDelete = useCallback(() => {
    if (!editingDebt) return;
    const deletedCopy = editingDebt;
    deleteDebt(deletedCopy);
    showToast({
      message: `Deleted Udhaar entry for ${deletedCopy.person}`,
      variant: 'danger',
      actionLabel: 'Undo',
      onAction: () => restoreDebt(deletedCopy),
    });
    onClose();
  }, [editingDebt, onClose]);

  return (
    <BottomSheet
      onClose={onClose}
      title={editingDebt ? 'Edit Udhaar Entry' : 'Add Udhaar Entry'}
      visible={visible}
    >
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        style={styles.maxHeight}
      >
        <View style={styles.chipRow}>
          <Chip
            label="I lent (They owe me)"
            onPress={() => setDirection('theyOwe')}
            selected={direction === 'theyOwe'}
          />
          <Chip
            label="I borrowed (I owe)"
            onPress={() => setDirection('iOwe')}
            selected={direction === 'iOwe'}
          />
        </View>

        <TextField
          label="Person"
          onChangeText={setPerson}
          placeholder="e.g. Aman, Priya"
          value={person}
        />

        <TextField
          keyboardType="decimal-pad"
          label={`Amount (${currency.symbol})`}
          onChangeText={setAmountText}
          placeholder="0"
          value={amountText}
        />

        <View style={styles.section}>
          <Text
            style={[
              styles.label,
              { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiMedium },
            ]}
          >
            {direction === 'theyOwe' ? 'Paid from' : 'Received in'}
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

        <TextField
          helperText="Format: YYYY-MM-DD"
          label="Date"
          onChangeText={setDateText}
          placeholder="YYYY-MM-DD"
          value={dateText}
        />

        <TextField
          label="Note (optional)"
          onChangeText={setNote}
          placeholder="Dinner split, urgent loan..."
          value={note}
        />

        <View style={styles.chipRow}>
          <Chip
            label="Old debt, do not change balance"
            onPress={() => setSkipBalanceChange((prev) => !prev)}
            selected={skipBalanceChange}
          />
        </View>

        <View style={styles.actions}>
          <AppButton
            errorMessage={errorMsg}
            fullWidth
            label={editingDebt ? 'Save Changes' : 'Save Entry'}
            onPress={handleSave}
            onResetState={() => setSaveState('idle')}
            state={saveState}
            successLabel="Saved"
            variant="primary"
          />
          {editingDebt ? (
            <AppButton
              fullWidth
              icon={<Trash2 size={16} color="#F5F7FF" strokeWidth={1.75} />}
              label="Delete Entry"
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
  maxHeight: { maxHeight: 590 },
  content: { gap: 12, paddingBottom: 10 },
  section: { gap: 6 },
  label: { fontSize: 12 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  actions: { gap: 10, marginTop: 4 },
});
