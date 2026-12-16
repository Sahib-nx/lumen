import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { Timestamp } from '@react-native-firebase/firestore';
import { Landmark, Wallet } from 'lucide-react-native';

import { AppButton, type AppButtonState, BottomSheet, TextField } from '@/components';
import { saveUserBalances } from '@/features/profile/api';
import { hapticError, hapticSuccess } from '@/lib/haptics';
import { showToast } from '@/lib/toastStore';
import { fromMinorUnits } from '@/lib/utils/date';
import { useTheme } from '@/theme';
import type { AccountBalances, CurrencyMeta } from '@/types/finance';

export interface BalancesSheetProps {
  visible: boolean;
  onClose: () => void;
  currency: CurrencyMeta;
  initialBalances?: AccountBalances;
  existingSetAt?: Timestamp | null;
  isInitialPrompt?: boolean;
  onSkipped?: () => void;
}

function parseSignedMinorInput(raw: string, multiplier: number): number | null {
  const cleaned = raw.replace(/,/g, '').trim();
  if (cleaned.length === 0) {
    return 0;
  }
  const num = Number(cleaned);
  if (!Number.isFinite(num)) {
    return null;
  }
  return Math.round(num * multiplier);
}

function formatInputInitial(minor: number | undefined, multiplier: number): string {
  if (minor === undefined) {
    return '';
  }
  return String(fromMinorUnits(minor, multiplier));
}

export function BalancesSheet({
  visible,
  onClose,
  currency,
  initialBalances,
  existingSetAt,
  isInitialPrompt = false,
  onSkipped,
}: BalancesSheetProps) {
  const { theme } = useTheme();
  const [prevVisible, setPrevVisible] = useState(visible);
  const [bankText, setBankText] = useState(() =>
    formatInputInitial(initialBalances?.bank, currency.minorMultiplier)
  );
  const [cashText, setCashText] = useState(() =>
    formatInputInitial(initialBalances?.cash, currency.minorMultiplier)
  );
  const [saveState, setSaveState] = useState<AppButtonState>('idle');
  const [errorMessage, setErrorMessage] = useState<string | undefined>(undefined);

  if (visible !== prevVisible) {
    setPrevVisible(visible);
    if (visible) {
      setBankText(formatInputInitial(initialBalances?.bank, currency.minorMultiplier));
      setCashText(formatInputInitial(initialBalances?.cash, currency.minorMultiplier));
      setSaveState('idle');
      setErrorMessage(undefined);
    }
  }

  const handleSave = useCallback(() => {
    setErrorMessage(undefined);
    const bankMinor = parseSignedMinorInput(bankText, currency.minorMultiplier);
    const cashMinor = parseSignedMinorInput(cashText, currency.minorMultiplier);

    if (bankMinor === null || cashMinor === null) {
      void hapticError();
      setErrorMessage('Enter valid numbers for Bank and Cash (leave blank for 0).');
      setSaveState('error');
      return;
    }

    setSaveState('loading');
    saveUserBalances(bankMinor, cashMinor, existingSetAt);
    setSaveState('success');
    void hapticSuccess();
    showToast({ message: 'Bank & Cash balances saved', variant: 'success' });

    setTimeout(() => {
      setSaveState('idle');
      onClose();
    }, 350);
  }, [bankText, cashText, currency.minorMultiplier, existingSetAt, onClose]);

  const handleSkip = useCallback(() => {
    onSkipped?.();
    onClose();
  }, [onClose, onSkipped]);

  return (
    <BottomSheet
      onClose={isInitialPrompt ? handleSkip : onClose}
      title={isInitialPrompt ? 'Set Your Balances' : 'Edit Bank & Cash'}
      visible={visible}
    >
      <View style={styles.container}>
        <Text
          style={[
            styles.desc,
            { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
          ]}
        >
          {isInitialPrompt
            ? 'Enter your current Bank and Cash amounts. New entries from now on will update them automatically — older entries stay untouched.'
            : 'Update your current Bank and Cash balances. Entries logged before you first enabled balances stay untouched.'}
        </Text>

        <TextField
          helperText="Includes bank accounts, UPI, and debit/credit balances"
          keyboardType="numeric"
          label={`Bank balance (${currency.symbol})`}
          onChangeText={setBankText}
          placeholder="0"
          rightSlot={<Landmark size={16} color={theme.colors.primary} strokeWidth={1.75} />}
          value={bankText}
        />

        <TextField
          helperText="Physical cash in your wallet"
          keyboardType="numeric"
          label={`Cash in hand (${currency.symbol})`}
          onChangeText={setCashText}
          placeholder="0"
          rightSlot={<Wallet size={16} color={theme.colors.accent} strokeWidth={1.75} />}
          value={cashText}
        />

        <View style={styles.actions}>
          <AppButton
            errorMessage={errorMessage}
            fullWidth
            label="Save Balances"
            onPress={handleSave}
            onResetState={() => setSaveState('idle')}
            state={saveState}
            successLabel="Saved"
            variant="primary"
          />
          {isInitialPrompt ? (
            <AppButton
              fullWidth
              label="Skip for now"
              onPress={handleSkip}
              variant="ghost"
            />
          ) : null}
        </View>
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  container: { gap: 14, paddingBottom: 8 },
  desc: { fontSize: 13, lineHeight: 19 },
  actions: { gap: 8, marginTop: 4 },
});
