import { useCallback } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Delete } from 'lucide-react-native';

import { useTheme } from '@/theme';
import { appendAmountKey } from '@/lib/utils/formatters';
import { PressableScale } from './PressableScale';

export { appendAmountKey };

const KEYPAD_ROWS: readonly (readonly string[])[] = [
  ['1', '2', '3'],
  ['4', '5', '6'],
  ['7', '8', '9'],
  ['.', '0', 'BACKSPACE'],
];

export interface AmountInputProps {
  value: string;
  onChange: (nextValue: string) => void;
  currencySymbol?: string;
  maxDecimals?: number;
  maxDigits?: number;
  label?: string;
}

export function AmountInput({
  value,
  onChange,
  currencySymbol = '₹',
  maxDecimals = 2,
  maxDigits = 8,
  label = 'Enter amount',
}: AmountInputProps) {
  const { theme } = useTheme();

  const handleKeyPress = useCallback(
    (key: string) => {
      onChange(appendAmountKey(value, key, maxDecimals, maxDigits));
    },
    [maxDecimals, maxDigits, onChange, value]
  );

  const handleClear = useCallback(() => {
    onChange('');
  }, [onChange]);

  const displayValue = value.length > 0 ? value : '0';

  return (
    <View style={styles.wrapper}>
      <Text
        style={[
          styles.label,
          { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiMedium },
        ]}
      >
        {label}
      </Text>

      <View style={styles.displayRow}>
        <Text
          style={[
            styles.currency,
            { color: theme.colors.primary, fontFamily: theme.fontFamilies.displayBold },
          ]}
        >
          {currencySymbol}
        </Text>
        <Text
          adjustsFontSizeToFit
          numberOfLines={1}
          style={[
            styles.amount,
            {
              color: value.length > 0 ? theme.colors.textPrimary : theme.colors.textMuted,
              fontFamily: theme.fontFamilies.displayBold,
            },
          ]}
        >
          {displayValue}
        </Text>
      </View>

      <View style={styles.keypad}>
        {KEYPAD_ROWS.map((row, rowIndex) => (
          <View key={rowIndex} style={styles.keypadRow}>
            {row.map((key) => {
              const isBackspace = key === 'BACKSPACE';
              return (
                <View key={key} style={styles.keyCell}>
                  <PressableScale
                    accessibilityLabel={isBackspace ? 'Delete digit' : `Key ${key}`}
                    accessibilityRole="button"
                    haptic="selection"
                    onLongPress={isBackspace ? handleClear : undefined}
                    onPress={() => handleKeyPress(key)}
                    style={[
                      styles.keyButton,
                      {
                        backgroundColor: theme.colors.surfaceSecondary,
                        borderColor: theme.colors.border,
                        borderRadius: theme.radius.button,
                      },
                    ]}
                  >
                    {isBackspace ? (
                      <Delete size={22} color={theme.colors.textPrimary} strokeWidth={1.75} />
                    ) : (
                      <Text
                        style={[
                          styles.keyText,
                          {
                            color: theme.colors.textPrimary,
                            fontFamily: theme.fontFamilies.displaySemiBold,
                          },
                        ]}
                      >
                        {key}
                      </Text>
                    )}
                  </PressableScale>
                </View>
              );
            })}
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    width: '100%',
    gap: 16,
  },
  label: {
    fontSize: 12,
    textAlign: 'center',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  displayRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 16,
  },
  currency: {
    fontSize: 28,
    letterSpacing: -0.5,
  },
  amount: {
    fontSize: 48,
    letterSpacing: -0.5,
    fontVariant: ['tabular-nums'],
  },
  keypad: {
    gap: 10,
  },
  keypadRow: {
    flexDirection: 'row',
    gap: 10,
  },
  keyCell: {
    flex: 1,
  },
  keyButton: {
    minHeight: 54,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  keyText: {
    fontSize: 22,
    fontVariant: ['tabular-nums'],
  },
});
