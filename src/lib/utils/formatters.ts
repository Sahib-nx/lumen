/**
 * Appends a keypad press to a raw numeric input string while enforcing decimal limits.
 */
export function appendAmountKey(
  current: string,
  key: string,
  maxDecimals = 2,
  maxDigits = 8
): string {
  if (key === 'BACKSPACE') {
    return current.length > 0 ? current.slice(0, -1) : '';
  }

  if (key === '.') {
    if (current.includes('.')) {
      return current;
    }
    return current.length === 0 ? '0.' : `${current}.`;
  }

  const [wholePart = '', decimalPart] = current.split('.');
  if (decimalPart !== undefined) {
    if (decimalPart.length >= maxDecimals) {
      return current;
    }
    return `${current}${key}`;
  }

  if (wholePart.length >= maxDigits) {
    return current;
  }

  if (current === '0') {
    return key;
  }

  return `${current}${key}`;
}

/**
 * Worklet-safe grouped number formatter (Indian comma grouping).
 */
export function formatGroupedNumber(num: number, decimals = 0): string {
  'worklet';
  const isNegative = num < 0;
  const abs = Math.abs(num);
  const fixed = abs.toFixed(decimals);
  const parts = fixed.split('.');
  const integerRaw = parts[0] ?? '0';
  const decimalPart = parts[1];

  let grouped = '';
  const len = integerRaw.length;
  if (len <= 3) {
    grouped = integerRaw;
  } else {
    const lastThree = integerRaw.slice(len - 3);
    const rest = integerRaw.slice(0, len - 3);
    let restGrouped = '';
    for (let i = rest.length - 1, count = 0; i >= 0; i -= 1) {
      restGrouped = `${rest[i]}${restGrouped}`;
      count += 1;
      if (count % 2 === 0 && i > 0) {
        restGrouped = `,${restGrouped}`;
      }
    }
    grouped = `${restGrouped},${lastThree}`;
  }

  const sign = isNegative ? '-' : '';
  return decimalPart !== undefined ? `${sign}${grouped}.${decimalPart}` : `${sign}${grouped}`;
}

/**
 * Returns budget health sweep colors (green -> amber -> red) based on progress ratio.
 */
export function getHealthRingColors(
  progress: number,
  colors: { success: string; warning: string; danger: string }
): readonly string[] {
  if (progress >= 0.95) {
    return [colors.danger, '#FB7185', colors.danger];
  }
  if (progress >= 0.7) {
    return [colors.warning, '#FB923C', colors.warning];
  }
  return [colors.success, '#22D3EE', colors.success];
}
