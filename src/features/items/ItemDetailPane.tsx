import { useCallback, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useFont } from '@shopify/react-native-skia';
import { GitMerge, Store, TrendingDown, TrendingUp } from 'lucide-react-native';
import { CartesianChart, Line } from 'victory-native';

import { AppButton, Card } from '@/components';
import { mergeTrackedItems } from '@/features/items/api';
import {
  buildMonthOverMonthComparison,
  canCompareItemUnits,
  getItemPriceSummary,
} from '@/features/items/itemMath';
import { hapticError, hapticLight, hapticSuccess } from '@/lib/haptics';
import { showToast } from '@/lib/toastStore';
import { formatCurrencyAmount, getDayKey } from '@/lib/utils/date';
import { useTheme } from '@/theme';
import type { CurrencyMeta, TrackedItem } from '@/types/finance';

const MANROPE_FONT = require('@expo-google-fonts/manrope/500Medium/Manrope_500Medium.ttf') as number;

export interface ItemDetailPaneProps {
  item: TrackedItem;
  allItems: readonly TrackedItem[];
  currency: CurrencyMeta;
  onMerged: (mergedTarget: TrackedItem) => void;
}

interface ChartPoint extends Record<string, unknown> {
  idx: number;
  priceMajor: number;
  label: string;
}

export function ItemDetailPane({
  item,
  allItems,
  currency,
  onMerged,
}: ItemDetailPaneProps) {
  const { theme } = useTheme();
  const axisFont = useFont(MANROPE_FONT, 11);
  const [mergeOpen, setMergeOpen] = useState(false);
  const [mergeSearch, setMergeSearch] = useState('');
  const [mergingId, setMergingId] = useState<string | null>(null);

  const summary = useMemo(() => getItemPriceSummary(item), [item]);
  const monthComparison = useMemo(
    () => buildMonthOverMonthComparison(item, currency),
    [currency, item]
  );

  const fmt = useCallback(
    (minor: number) => formatCurrencyAmount(minor, currency.symbol, currency.minorMultiplier),
    [currency.minorMultiplier, currency.symbol]
  );

  const chartData = useMemo<ChartPoint[]>(
    () =>
      summary.sortedEntries.map((entry, idx) => {
        const d =
          typeof entry.date.toDate === 'function' ? entry.date.toDate() : new Date(0);
        const mm = String(d.getMonth() + 1).padStart(2, '0');
        const dd = String(d.getDate()).padStart(2, '0');
        return {
          idx,
          priceMajor: entry.unitPrice / currency.minorMultiplier,
          label: `${dd}/${mm}`,
        };
      }),
    [currency.minorMultiplier, summary.sortedEntries]
  );

  const mergeCandidates = useMemo(() => {
    const q = mergeSearch.trim().toLowerCase();
    return allItems.filter((other) => {
      if (other.id === item.id || !canCompareItemUnits(other.unit, item.unit)) {
        return false;
      }
      return q ? other.displayName.toLowerCase().includes(q) : true;
    });
  }, [allItems, item.id, item.unit, mergeSearch]);

  const handleMerge = useCallback(
    async (sourceItem: TrackedItem) => {
      setMergingId(sourceItem.id);
      try {
        const merged = await mergeTrackedItems(sourceItem, item);
        void hapticSuccess();
        setMergeOpen(false);
        setMergeSearch('');
        showToast({
          message: `Merged ${sourceItem.displayName} into ${merged.displayName}`,
          variant: 'success',
        });
        onMerged(merged);
      } catch (error: unknown) {
        void hapticError();
        showToast({
          message: error instanceof Error ? error.message : 'Unable to merge items.',
          variant: 'danger',
        });
      } finally {
        setMergingId(null);
      }
    },
    [item, onMerged]
  );

  const latestMinor = summary.latestEntry?.unitPrice ?? 0;
  const deltaMinor = summary.deltaFromPreviousMinor;
  const cheapestDate =
    summary.cheapestEntry && typeof summary.cheapestEntry.date.toDate === 'function'
      ? getDayKey(summary.cheapestEntry.date.toDate())
      : null;

  return (
    <View style={styles.stack}>
      <Card>
        <View style={styles.headerRow}>
          <View style={styles.flex}>
            <Text
              style={[
                styles.title,
                { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.displayBold },
              ]}
            >
              {item.displayName}
            </Text>
            <Text
              style={[
                styles.subtitle,
                { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
              ]}
            >
              Per {item.unit} · {summary.sortedEntries.length}{' '}
              {summary.sortedEntries.length === 1 ? 'receipt' : 'receipts'}
            </Text>
          </View>
          {summary.latestEntry ? (
            <View style={styles.priceBadgeCol}>
              <Text
                style={[
                  styles.heroPrice,
                  { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.displayBold },
                ]}
              >
                {fmt(latestMinor)}/{item.unit}
              </Text>
              {deltaMinor !== null ? (
                <Text
                  style={[
                    styles.deltaLabel,
                    {
                      color:
                        deltaMinor > 0
                          ? theme.colors.danger
                          : deltaMinor < 0
                            ? theme.colors.primary
                            : theme.colors.textSecondary,
                      fontFamily: theme.fontFamilies.uiSemiBold,
                    },
                  ]}
                >
                  {deltaMinor > 0
                    ? `+${fmt(deltaMinor)} vs prev`
                    : deltaMinor < 0
                      ? `-${fmt(Math.abs(deltaMinor))} vs prev`
                      : 'Same as prev'}
                </Text>
              ) : null}
            </View>
          ) : null}
        </View>

        {monthComparison ? (
          <View
            style={[
              styles.comparisonBanner,
              {
                backgroundColor: theme.colors.surfaceSecondary,
                borderColor: theme.colors.border,
              },
            ]}
          >
            {monthComparison.includes('more than') ? (
              <TrendingUp size={16} color={theme.colors.danger} strokeWidth={1.75} />
            ) : (
              <TrendingDown size={16} color={theme.colors.primary} strokeWidth={1.75} />
            )}
            <Text
              style={[
                styles.comparisonText,
                { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiMedium },
              ]}
            >
              {monthComparison}
            </Text>
          </View>
        ) : null}
      </Card>

      {summary.cheapestEntry ? (
        <Card>
          <View style={styles.cheapestRow}>
            <View
              style={[
                styles.storeIconWrap,
                { backgroundColor: theme.colors.primarySoft },
              ]}
            >
              <Store size={18} color={theme.colors.primary} strokeWidth={1.75} />
            </View>
            <View style={styles.flex}>
              <Text
                style={[
                  styles.overline,
                  { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiMedium },
                ]}
              >
                CHEAPEST FROM YOUR RECEIPTS
              </Text>
              <Text
                style={[
                  styles.cheapestShop,
                  { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold },
                ]}
              >
                {summary.cheapestEntry.merchant || 'Unknown shop'}
              </Text>
              {cheapestDate ? (
                <Text
                  style={[
                    styles.cheapestDate,
                    { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
                  ]}
                >
                  Paid on {cheapestDate}
                </Text>
              ) : null}
            </View>
            <Text
              style={[
                styles.cheapestPrice,
                { color: theme.colors.primary, fontFamily: theme.fontFamilies.displayBold },
              ]}
            >
              {fmt(summary.cheapestEntry.unitPrice)}/{item.unit}
            </Text>
          </View>
        </Card>
      ) : null}

      <Card>
        <Text
          style={[
            styles.cardTitle,
            { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiBold },
          ]}
        >
          Price History
        </Text>
        {chartData.length >= 2 ? (
          <View style={styles.chartBox}>
            <CartesianChart
              data={chartData}
              domainPadding={{ top: 18, bottom: 10, left: 10, right: 10 }}
              frame={{ lineColor: theme.colors.divider, lineWidth: 1 }}
              xAxis={{
                font: axisFont,
                tickCount: Math.min(5, chartData.length),
                lineColor: theme.colors.divider,
                labelColor: theme.colors.textSecondary,
                formatXLabel: (val) => chartData[Math.round(Number(val))]?.label ?? '',
              }}
              xKey="idx"
              yAxis={[
                {
                  font: axisFont,
                  tickCount: 4,
                  lineColor: theme.colors.divider,
                  labelColor: theme.colors.textSecondary,
                  formatYLabel: (val) => `${currency.symbol}${Math.round(Number(val))}`,
                },
              ]}
              yKeys={['priceMajor']}
            >
              {({ points }) => (
                <Line
                  color={theme.colors.primary}
                  curveType="linear"
                  points={points.priceMajor}
                  strokeWidth={2.5}
                />
              )}
            </CartesianChart>
          </View>
        ) : (
          <Text
            style={[
              styles.singlePointText,
              { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
            ]}
          >
            Scan one more receipt with {item.displayName} ({item.unit}) to view its price trend chart.
          </Text>
        )}

        <View style={[styles.historyList, { borderTopColor: theme.colors.divider }]}>
          {[...summary.sortedEntries].reverse().map((entry, idx) => {
            const dStr =
              typeof entry.date.toDate === 'function' ? getDayKey(entry.date.toDate()) : '';
            return (
              <View key={`${entry.transactionId}_${idx}`} style={styles.historyRow}>
                <View style={styles.flex}>
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.historyMerchant,
                      { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiMedium },
                    ]}
                  >
                    {entry.merchant || 'Receipt'}
                  </Text>
                  <Text
                    style={[
                      styles.historyMeta,
                      { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
                    ]}
                  >
                    {dStr} · {entry.quantity} {item.unit}
                  </Text>
                </View>
                <Text
                  style={[
                    styles.historyPrice,
                    { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.displayMedium },
                  ]}
                >
                  {fmt(entry.unitPrice)}/{item.unit}
                </Text>
              </View>
            );
          })}
        </View>
      </Card>

      <Card>
        <View style={styles.mergeHeader}>
          <View style={styles.flex}>
            <Text
              style={[
                styles.cardTitle,
                { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiBold, marginBottom: 2 },
              ]}
            >
              Same Product Elsewhere?
            </Text>
            <Text
              style={[
                styles.historyMeta,
                { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
              ]}
            >
              Combine duplicate entries (same unit: {item.unit}) into {item.displayName}.
            </Text>
          </View>
          <AppButton
            icon={<GitMerge size={15} color={theme.colors.textPrimary} strokeWidth={1.75} />}
            label={mergeOpen ? 'Close' : 'Merge'}
            onPress={() => {
              void hapticLight();
              setMergeOpen((prev) => !prev);
            }}
            variant="secondary"
          />
        </View>

        {mergeOpen ? (
          <View style={styles.mergeBox}>
            <TextInput
              accessibilityLabel="Filter items to merge"
              onChangeText={setMergeSearch}
              placeholder={`Search ${item.unit} items to merge...`}
              placeholderTextColor={theme.colors.textSecondary}
              style={[
                styles.mergeInput,
                {
                  color: theme.colors.textPrimary,
                  backgroundColor: theme.colors.surfaceSecondary,
                  borderColor: theme.colors.border,
                  fontFamily: theme.fontFamilies.uiRegular,
                },
              ]}
              value={mergeSearch}
            />
            {mergeCandidates.length === 0 ? (
              <Text
                style={[
                  styles.historyMeta,
                  { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
                ]}
              >
                No other {item.unit} items available to merge.
              </Text>
            ) : (
              mergeCandidates.slice(0, 12).map((candidate) => (
                <Pressable
                  key={candidate.id}
                  accessibilityRole="button"
                  disabled={mergingId !== null}
                  onPress={() => void handleMerge(candidate)}
                  style={[
                    styles.mergeCandidateRow,
                    {
                      backgroundColor: theme.colors.surfaceSecondary,
                      borderColor: theme.colors.border,
                    },
                  ]}
                >
                  <View style={styles.flex}>
                    <Text
                      style={[
                        styles.historyMerchant,
                        { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiMedium },
                      ]}
                    >
                      {candidate.displayName}
                    </Text>
                    <Text
                      style={[
                        styles.historyMeta,
                        { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
                      ]}
                    >
                      {candidate.entries.length}{' '}
                      {candidate.entries.length === 1 ? 'receipt' : 'receipts'} · {candidate.unit}
                    </Text>
                  </View>
                  <Text
                    style={[
                      styles.mergeActionText,
                      { color: theme.colors.primary, fontFamily: theme.fontFamilies.uiSemiBold },
                    ]}
                  >
                    {mergingId === candidate.id ? 'Merging...' : 'Merge in'}
                  </Text>
                </Pressable>
              ))
            )}
          </View>
        ) : null}
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 12 },
  flex: { flex: 1 },
  headerRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 },
  title: { fontSize: 22, letterSpacing: -0.3 },
  subtitle: { fontSize: 13, marginTop: 2 },
  priceBadgeCol: { alignItems: 'flex-end' },
  heroPrice: { fontSize: 20, fontVariant: ['tabular-nums'] },
  deltaLabel: { fontSize: 12, marginTop: 2, fontVariant: ['tabular-nums'] },
  comparisonBanner: {
    marginTop: 12,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  comparisonText: { flex: 1, fontSize: 13, lineHeight: 18 },
  cheapestRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  storeIconWrap: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  overline: { fontSize: 11, letterSpacing: 0.6 },
  cheapestShop: { fontSize: 16, marginTop: 2 },
  cheapestDate: { fontSize: 12, marginTop: 1 },
  cheapestPrice: { fontSize: 17, fontVariant: ['tabular-nums'] },
  cardTitle: { fontSize: 15, marginBottom: 10 },
  chartBox: { height: 180, marginBottom: 12 },
  singlePointText: { fontSize: 13, lineHeight: 19, marginBottom: 12 },
  historyList: { borderTopWidth: 1, paddingTop: 10, gap: 10 },
  historyRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  historyMerchant: { fontSize: 14 },
  historyMeta: { fontSize: 12, marginTop: 1 },
  historyPrice: { fontSize: 14, fontVariant: ['tabular-nums'] },
  mergeHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  mergeBox: { marginTop: 12, gap: 8 },
  mergeInput: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  mergeCandidateRow: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    minHeight: 48,
  },
  mergeActionText: { fontSize: 13 },
});
