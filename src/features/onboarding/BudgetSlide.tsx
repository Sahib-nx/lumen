import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { AppButton, type AppButtonState, Card, Chip, TextField } from '@/components';
import { useTheme } from '@/theme';
import type { CurrencyMeta } from '@/types/finance';

export interface BudgetSlideProps {
  width: number;
  currencyMeta: CurrencyMeta;
  name: string;
  onChangeName: (value: string) => void;
  incomeText: string;
  onChangeIncome: (value: string) => void;
  budgetText: string;
  onChangeBudget: (value: string) => void;
  saveState: AppButtonState;
  error?: string;
  onFinish: () => void;
}

export function BudgetSlide({
  width,
  currencyMeta,
  name,
  onChangeName,
  incomeText,
  onChangeIncome,
  budgetText,
  onChangeBudget,
  saveState,
  error,
  onFinish,
}: BudgetSlideProps) {
  const { theme } = useTheme();
  const parsedIncome = Number(incomeText.replace(/,/g, '')) || 0;

  return (
    <ScrollView
      contentContainerStyle={styles.slideScroll}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      style={{ width }}
    >
      <View style={styles.slideInner}>
        <Text
          style={[
            styles.title,
            { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.displayBold },
          ]}
        >
          Monthly baseline
        </Text>
        <Text
          style={[
            styles.subtitle,
            { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
          ]}
        >
          Set your monthly income and spending target so Lumen can compute your safe daily spend.
        </Text>

        <Card style={styles.card}>
          <View style={styles.fields}>
            <TextField label="Your name" onChangeText={onChangeName} value={name} />
            <TextField
              helperText={`Optional monthly take-home in ${currencyMeta.code}`}
              keyboardType="numeric"
              label={`Monthly income (${currencyMeta.symbol})`}
              onChangeText={onChangeIncome}
              value={incomeText}
            />
            <TextField
              helperText={`Total spending target for this month (${currencyMeta.symbol})`}
              keyboardType="numeric"
              label={`First monthly budget (${currencyMeta.symbol})`}
              onChangeText={onChangeBudget}
              value={budgetText}
            />
          </View>

          {parsedIncome > 0 ? (
            <View style={styles.presetRow}>
              {[
                { label: '50% Needs', pct: 0.5 },
                { label: '70% Target', pct: 0.7 },
                { label: '80% Flex', pct: 0.8 },
              ].map((preset) => (
                <Chip
                  key={preset.label}
                  label={preset.label}
                  onPress={() => onChangeBudget(String(Math.round(parsedIncome * preset.pct)))}
                />
              ))}
            </View>
          ) : null}
        </Card>

        <AppButton
          errorMessage={error}
          fullWidth
          label="Finish Setup"
          onPress={onFinish}
          state={saveState}
          successLabel="Ready"
          variant="primary"
        />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  slideScroll: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 20, paddingVertical: 20 },
  slideInner: { width: '100%', maxWidth: 560, alignSelf: 'center', gap: 16 },
  title: { fontSize: 32, letterSpacing: -0.5 },
  subtitle: { fontSize: 15, lineHeight: 22 },
  card: { width: '100%' },
  fields: { gap: 12 },
  presetRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
});
