import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Landmark, Wallet } from 'lucide-react-native';

import {
  AppButton,
  type AppButtonState,
  BottomSheet,
  Chip,
  TextField,
} from '@/components';
import { addDebtPayment } from '@/features/debts/api';
import { getDebtPendingMinor } from '@/features/debts/debtMath';
import { hapticError, hapticSuccess } from '@/lib/haptics';
import { showToast } from '@/lib/toastStore';
import { formatCurrencyAmount, fromMinorUnits, toMinorUnits } from '@/lib/utils/date';
import { useTheme } from '@/theme';
import type { AccountType, CurrencyMeta, DebtEntry } from '@/types/finance';

export interface DebtPaymentSheetProps {
  visible: boolean;
  onClose: () => void;
  debt: DebtEntry | null;
  currency: CurrencyMeta;
}

export function DebtPaymentSheet({
  visible,
  onClose,
  debt,
  currency,
}: DebtPaymentSheetProps) {
  const { theme } = useTheme();
  const [prevVisible, setPrevVisible] = useState(visible);
  const [prevDebtId, setPrevDebtId] = useState<string | undefined>(debt?.id);

  const pendingMinor = debt ? getDebtPendingMinor(debt) : 0;
  const [amountText, setAmountText] = useState('');
  const [account, setAccount] = useState<AccountType>(() => debt?.account ?? 'bank');
  const [note, setNote] = useState('');
  const [skipBalanceChange, setSkipBalanceChange] = useState(false);
  const [saveState, setSaveState] = useState<AppButtonState>('idle');
  const [errorMsg, setErrorMsg] = useState<string | undefined>(undefined);

  if (visible !== prevVisible || (visible && debt?.id !== prevDebtId)) {
    setPrevVisible(visible);
    setPrevDebtId(debt?.id);
    if (visible && debt) {
      setAmountText(String(fromMinorUnits(getDebtPendingMinor(debt), currency.minorMultiplier)));
      setAccount(debt.account);
      setNote('');
      setSkipBalanceChange(false);
      setSaveState('idle');
      setErrorMsg(undefined);
    }
  }

  const handleSave = () => {
    if (!debt) return;
    setErrorMsg(undefined);
    const amountMinor = toMinorUnits(amountText, currency.minorMultiplier);
    if (amountMinor <= 0) {
      void hapticError();
      setErrorMsg('Enter an amount greater than zero.');
      setSaveState('error');
      return;
    }

    const maxPending = getDebtPendingMinor(debt);
    if (amountMinor > maxPending) {
      void hapticError();
      setErrorMsg(
        `Payment exceeds pending ${formatCurrencyAmount(maxPending, currency.symbol, currency.minorMultiplier)}.`
      );
      setSaveState('error');
      return;
    }

    setSaveState('loading');
    addDebtPayment(debt, {
      amount: amountMinor,
      account,
      date: new Date(),
      note: note.trim(),
      skipBalanceChange,
    });

    setSaveState('success');
    void hapticSuccess();
    showToast({
      message:
        debt.direction === 'theyOwe'
          ? `Recorded ${currency.symbol}${amountText} received from ${debt.person}`
          : `Recorded ${currency.symbol}${amountText} paid to ${debt.person}`,
      variant: 'success',
    });

    setTimeout(() => {
      setSaveState('idle');
      onClose();
    }, 350);
  };

  if (!debt) {
    return null;
  }

  const isTheyOwe = debt.direction === 'theyOwe';

  return (
    <BottomSheet
      onClose={onClose}
      title={isTheyOwe ? `Receive from ${debt.person}` : `Pay ${debt.person}`}
      visible={visible}
    >
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Text
          style={[
            styles.subline,
            { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
          ]}
        >
          Pending: {formatCurrencyAmount(pendingMinor, currency.symbol, currency.minorMultiplier)}
        </Text>

        <TextField
          keyboardType="decimal-pad"
          label={`Payment amount (${currency.symbol})`}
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
            {isTheyOwe ? 'Received in' : 'Paid from'}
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
          label="Note (optional)"
          onChangeText={setNote}
          placeholder="Part payment..."
          value={note}
        />

        <View style={styles.chipRow}>
          <Chip
            label="Old debt, do not change balance"
            onPress={() => setSkipBalanceChange((prev) => !prev)}
            selected={skipBalanceChange}
          />
        </View>

        <AppButton
          errorMessage={errorMsg}
          fullWidth
          label={isTheyOwe ? 'Record Received' : 'Record Payment'}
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
  content: { gap: 12, paddingBottom: 10 },
  subline: { fontSize: 13 },
  section: { gap: 6 },
  label: { fontSize: 12 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
