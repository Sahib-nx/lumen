import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { AmountInput, AppButton, Card, TextField } from '@/components';
import { showToast } from '@/lib/toastStore';
import { useTheme } from '@/theme';

export function GalleryInputsSection() {
  const { theme } = useTheme();
  const [note, setNote] = useState('Blue Tokai iced latte');
  const [budget, setBudget] = useState('');
  const [amountText, setAmountText] = useState('240');

  return (
    <View style={styles.stack}>
      <Card>
        <Text
          style={[
            styles.sectionTitle,
            { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold },
          ]}
        >
          TextField States
        </Text>
        <View style={styles.fields}>
          <TextField
            helperText="AI auto-categorizes merchants as you type"
            label="Expense description"
            onChangeText={setNote}
            value={note}
          />
          <TextField
            error="Enter a monthly target above ₹500"
            keyboardType="numeric"
            label="Monthly budget"
            onChangeText={setBudget}
            value={budget}
          />
        </View>
      </Card>

      <Card>
        <AmountInput label="Amount Keypad" onChange={setAmountText} value={amountText} />
      </Card>

      <Card>
        <Text
          style={[
            styles.sectionTitle,
            { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold },
          ]}
        >
          Toast Variants
        </Text>
        <View style={styles.rowWrap}>
          <AppButton
            label="Info"
            onPress={() => showToast({ message: 'Synced with local cache', variant: 'info' })}
            variant="secondary"
          />
          <AppButton
            label="Warning"
            onPress={() =>
              showToast({ message: '85% of Dining budget used', variant: 'warning' })
            }
            variant="secondary"
          />
          <AppButton
            label="Danger + Undo"
            onPress={() =>
              showToast({
                message: 'Deleted ₹420 Uber ride',
                variant: 'danger',
                actionLabel: 'Undo',
                onAction: () => showToast({ message: 'Restored Uber ride', variant: 'success' }),
              })
            }
            variant="danger"
          />
        </View>
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  stack: {
    gap: 16,
  },
  sectionTitle: {
    fontSize: 16,
    marginBottom: 12,
  },
  fields: {
    gap: 14,
  },
  rowWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
});
