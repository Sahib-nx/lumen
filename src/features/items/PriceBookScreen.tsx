import { memo, useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { FlashList, type ListRenderItem } from '@shopify/flash-list';
import { useRouter } from 'expo-router';
import { ArrowLeft, BookOpen, ScanLine, X } from 'lucide-react-native';

import {
  BottomSheet,
  Card,
  EmptyState,
  GlassHeader,
  OfflinePill,
  PressableScale,
  Skeleton,
  SyncingDot,
  TextField,
} from '@/components';
import { useTrackedItems } from '@/features/items/api';
import { ItemDetailPane } from '@/features/items/ItemDetailPane';
import { getItemPriceSummary, sortAndFilterTrackedItems } from '@/features/items/itemMath';
import { useProfile } from '@/features/profile/api';
import { useBreakpoint } from '@/hooks/useBreakpoint';
import { hapticLight } from '@/lib/haptics';
import { formatCurrencyAmount, getDayKey } from '@/lib/utils/date';
import { useTheme } from '@/theme';
import { CURRENCY_MAP, type CurrencyMeta, type TrackedItem } from '@/types/finance';

interface PriceBookRowProps {
  item: TrackedItem;
  currency: CurrencyMeta;
  selected: boolean;
  onPress: (item: TrackedItem) => void;
}

const PriceBookRow = memo(function PriceBookRow({
  item,
  currency,
  selected,
  onPress,
}: PriceBookRowProps) {
  const { theme } = useTheme();
  const summary = useMemo(() => getItemPriceSummary(item), [item]);
  const latest = summary.latestEntry;
  const delta = summary.deltaFromPreviousMinor;

  const fmt = (minor: number) =>
    formatCurrencyAmount(minor, currency.symbol, currency.minorMultiplier);

  const latestDateStr =
    latest && typeof latest.date.toDate === 'function' ? getDayKey(latest.date.toDate()) : '';

  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => onPress(item)}
      style={({ pressed }) => [
        styles.rowCard,
        {
          backgroundColor: selected ? theme.colors.primarySoft : theme.colors.surface,
          borderColor: selected ? theme.colors.primary : theme.colors.border,
          opacity: pressed ? 0.88 : 1,
        },
      ]}
    >
      <View style={styles.rowLeft}>
        <Text
          numberOfLines={1}
          style={[
            styles.rowTitle,
            { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold },
          ]}
        >
          {item.displayName}
        </Text>
        <Text
          numberOfLines={1}
          style={[
            styles.rowMeta,
            { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
          ]}
        >
          {latest ? `${latest.merchant || 'Receipt'} · ${latestDateStr}` : item.unit} ·{' '}
          {item.entries.length} {item.entries.length === 1 ? 'price' : 'prices'}
        </Text>
      </View>

      <View style={styles.rowRight}>
        <Text
          style={[
            styles.rowPrice,
            { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.displayBold },
          ]}
        >
          {latest ? `${fmt(latest.unitPrice)}/${item.unit}` : '—'}
        </Text>
        {delta !== null ? (
          <View
            style={[
              styles.deltaPill,
              {
                backgroundColor:
                  delta > 0
                    ? theme.colors.coralSoft
                    : delta < 0
                      ? theme.colors.primarySoft
                      : theme.colors.surfaceSecondary,
              },
            ]}
          >
            <Text
              style={[
                styles.deltaPillText,
                {
                  color:
                    delta > 0
                      ? theme.colors.danger
                      : delta < 0
                        ? theme.colors.primary
                        : theme.colors.textSecondary,
                  fontFamily: theme.fontFamilies.uiSemiBold,
                },
              ]}
            >
              {delta > 0
                ? `+${fmt(delta)}`
                : delta < 0
                  ? `-${fmt(Math.abs(delta))}`
                  : 'No change'}
            </Text>
          </View>
        ) : (
          <Text
            style={[
              styles.firstBadge,
              { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
            ]}
          >
            1st price
          </Text>
        )}
      </View>
    </Pressable>
  );
});

function keyExtractor(item: TrackedItem): string {
  return item.id;
}

export function PriceBookScreen() {
  const { theme } = useTheme();
  const router = useRouter();
  const { isTablet } = useBreakpoint();
  const { profile } = useProfile();
  const currency = CURRENCY_MAP[profile?.currency ?? 'INR'];
  const { items, loading } = useTrackedItems();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const filteredItems = useMemo(
    () => sortAndFilterTrackedItems(items, searchQuery),
    [items, searchQuery]
  );

  const selectedItem = useMemo(
    () => (selectedId ? (items.find((item) => item.id === selectedId) ?? null) : null),
    [items, selectedId]
  );

  const hasPendingWrites = useMemo(
    () => items.some((item) => item.hasPendingWrites),
    [items]
  );

  const handleSelectItem = useCallback((item: TrackedItem) => {
    void hapticLight();
    setSelectedId(item.id);
  }, []);

  const handleMerged = useCallback((mergedTarget: TrackedItem) => {
    setSelectedId(mergedTarget.id);
  }, []);

  const renderItem: ListRenderItem<TrackedItem> = useCallback(
    ({ item }) => (
      <PriceBookRow
        currency={currency}
        item={item}
        onPress={handleSelectItem}
        selected={selectedItem?.id === item.id}
      />
    ),
    [currency, handleSelectItem, selectedItem?.id]
  );

  return (
    <View style={[styles.flex, { backgroundColor: theme.colors.bg }]}>
      <GlassHeader
        leftAction={
          <PressableScale
            accessibilityLabel="Back"
            onPress={() => router.back()}
            style={styles.backBtn}
          >
            <ArrowLeft size={22} color={theme.colors.textPrimary} strokeWidth={1.75} />
          </PressableScale>
        }
        rightAction={
          <View style={styles.headerRight}>
            <SyncingDot visible={hasPendingWrites} />
            <PressableScale
              accessibilityLabel="Scan receipt"
              onPress={() => router.push('/scan')}
              style={[
                styles.scanBtn,
                { backgroundColor: theme.colors.primarySoft, borderColor: theme.colors.primary },
              ]}
            >
              <ScanLine size={18} color={theme.colors.primary} strokeWidth={1.75} />
            </PressableScale>
          </View>
        }
        subtitle={`${items.length} tracked ${items.length === 1 ? 'item' : 'items'}`}
        title="My Price Book"
      />
      <OfflinePill />

      <View style={[styles.searchContainer, isTablet ? styles.tabletSearch : undefined]}>
        <TextField
          label="Search item or shop"
          onChangeText={setSearchQuery}
          rightSlot={
            searchQuery.length > 0 ? (
              <PressableScale accessibilityLabel="Clear search" onPress={() => setSearchQuery('')}>
                <X size={16} color={theme.colors.textSecondary} strokeWidth={1.75} />
              </PressableScale>
            ) : null
          }
          value={searchQuery}
        />
      </View>

      {loading && items.length === 0 ? (
        <View style={styles.skeletonWrap}>
          <Skeleton borderRadius={16} height={74} />
          <Skeleton borderRadius={16} height={74} />
          <Skeleton borderRadius={16} height={74} />
        </View>
      ) : items.length === 0 ? (
        <View style={styles.emptyWrap}>
          <EmptyState
            actionLabel="Scan Receipt"
            icon={<BookOpen size={30} color={theme.colors.primary} strokeWidth={1.75} />}
            message="Scan receipts to build this. Lumen saves normal item names, converts units like g to kg and ml to L, and shows your cheapest shop."
            onAction={() => router.push('/scan')}
          />
        </View>
      ) : (
        <View style={[styles.body, isTablet ? styles.tabletBody : undefined]}>
          <View style={[styles.listPane, isTablet ? styles.tabletListPane : undefined]}>
            {filteredItems.length === 0 ? (
              <View style={styles.emptyWrap}>
                <EmptyState
                  actionLabel="Clear search"
                  icon={<BookOpen size={28} color={theme.colors.textSecondary} strokeWidth={1.75} />}
                  message={`No items or shops matched "${searchQuery.trim()}".`}
                  onAction={() => setSearchQuery('')}
                />
              </View>
            ) : (
              <FlashList
                contentContainerStyle={styles.listContent}
                data={filteredItems}
                extraData={selectedItem?.id}
                keyExtractor={keyExtractor}
                renderItem={renderItem}
                showsVerticalScrollIndicator={false}
              />
            )}
          </View>

          {isTablet ? (
            <View style={styles.tabletDetailPane}>
              <ScrollView
                contentContainerStyle={styles.detailScrollContent}
                showsVerticalScrollIndicator={false}
              >
                {selectedItem ? (
                  <ItemDetailPane
                    allItems={items}
                    currency={currency}
                    item={selectedItem}
                    onMerged={handleMerged}
                  />
                ) : (
                  <Card style={styles.tabletPlaceholderCard}>
                    <BookOpen size={28} color={theme.colors.primary} strokeWidth={1.75} />
                    <Text
                      style={[
                        styles.placeholderTitle,
                        { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold },
                      ]}
                    >
                      Select an item
                    </Text>
                    <Text
                      style={[
                        styles.placeholderSub,
                        { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
                      ]}
                    >
                      Tap any item on the left to see its price chart, cheapest shop, and merge duplicates.
                    </Text>
                  </Card>
                )}
              </ScrollView>
            </View>
          ) : null}
        </View>
      )}

      {!isTablet ? (
        <BottomSheet
          onClose={() => setSelectedId(null)}
          title={selectedItem?.displayName ?? 'Item Details'}
          visible={Boolean(selectedItem)}
        >
          {selectedItem ? (
            <ScrollView
              contentContainerStyle={styles.sheetScroll}
              showsVerticalScrollIndicator={false}
            >
              <ItemDetailPane
                allItems={items}
                currency={currency}
                item={selectedItem}
                onMerged={handleMerged}
              />
            </ScrollView>
          ) : null}
        </BottomSheet>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  backBtn: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  scanBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchContainer: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 6 },
  tabletSearch: { paddingHorizontal: 28, maxWidth: 1120, width: '100%', alignSelf: 'center' },
  skeletonWrap: { padding: 16, gap: 10 },
  emptyWrap: { flex: 1, justifyContent: 'center', padding: 20 },
  body: { flex: 1 },
  tabletBody: {
    flexDirection: 'row',
    gap: 18,
    paddingHorizontal: 28,
    maxWidth: 1120,
    width: '100%',
    alignSelf: 'center',
  },
  listPane: { flex: 1 },
  tabletListPane: { flex: 1 },
  tabletDetailPane: { flex: 1.15 },
  listContent: { padding: 16, paddingTop: 8, paddingBottom: 48 },
  rowCard: {
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    minHeight: 68,
  },
  rowLeft: { flex: 1, gap: 3 },
  rowTitle: { fontSize: 15 },
  rowMeta: { fontSize: 12 },
  rowRight: { alignItems: 'flex-end', gap: 4 },
  rowPrice: { fontSize: 15, fontVariant: ['tabular-nums'] },
  deltaPill: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 },
  deltaPillText: { fontSize: 11, fontVariant: ['tabular-nums'] },
  firstBadge: { fontSize: 11 },
  detailScrollContent: { paddingTop: 8, paddingBottom: 48 },
  tabletPlaceholderCard: { alignItems: 'center', paddingVertical: 36, gap: 8 },
  placeholderTitle: { fontSize: 16 },
  placeholderSub: { fontSize: 13, textAlign: 'center', lineHeight: 19, maxWidth: 300 },
  sheetScroll: { paddingBottom: 28 },
});
