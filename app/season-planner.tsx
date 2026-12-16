import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ArrowLeft, CalendarHeart, Plus } from 'lucide-react-native';

import {
  Card,
  EmptyState,
  ErrorBoundary,
  GlassHeader,
  OfflinePill,
  PressableScale,
  SyncingDot,
} from '@/components';
import { useSeasonEvents } from '@/features/events/api';
import { computeEventSetAsideMetrics } from '@/features/events/eventMath';
import { SeasonEventFormSheet } from '@/features/events/SeasonEventFormSheet';
import { useProfile } from '@/features/profile/api';
import { useBreakpoint } from '@/hooks/useBreakpoint';
import { formatCurrencyAmount, getDayKey } from '@/lib/utils/date';
import { useTheme } from '@/theme';
import { CURRENCY_MAP, type SeasonEvent } from '@/types/finance';

function SeasonPlannerContent() {
  const { theme } = useTheme();
  const router = useRouter();
  const { isTablet } = useBreakpoint();
  const { profile } = useProfile();
  const { events, hasPendingWrites } = useSeasonEvents();
  const currency = CURRENCY_MAP[profile?.currency ?? 'INR'];

  const [sheetOpen, setSheetOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<SeasonEvent | null>(null);

  const openCreate = () => {
    setEditingEvent(null);
    setSheetOpen(true);
  };

  const openEdit = (event: SeasonEvent) => {
    setEditingEvent(event);
    setSheetOpen(true);
  };

  const fmt = (minor: number) =>
    formatCurrencyAmount(minor, currency.symbol, currency.minorMultiplier);

  return (
    <View style={[styles.flex, { backgroundColor: theme.colors.bg }]}>
      <GlassHeader
        leftAction={
          <PressableScale
            accessibilityLabel="Go back"
            onPress={() => router.back()}
            style={styles.iconBtn}
          >
            <ArrowLeft size={20} color={theme.colors.textPrimary} strokeWidth={1.75} />
          </PressableScale>
        }
        rightAction={
          <View style={styles.headerRight}>
            <SyncingDot visible={hasPendingWrites} />
            <PressableScale
              accessibilityLabel="Add season event"
              onPress={openCreate}
              style={[
                styles.addBtn,
                { backgroundColor: theme.colors.primarySoft, borderColor: theme.colors.border },
              ]}
            >
              <Plus size={18} color={theme.colors.primary} strokeWidth={2} />
            </PressableScale>
          </View>
        }
        subtitle="Set aside weekly for upcoming occasions"
        title="Season Planner"
      />
      <OfflinePill />

      <ScrollView
        contentContainerStyle={[styles.scroll, isTablet ? styles.tabletScroll : undefined]}
        showsVerticalScrollIndicator={false}
      >
        {events.length === 0 ? (
          <Card>
            <EmptyState
              actionLabel="Add Event"
              icon={<CalendarHeart size={22} color={theme.colors.primary} strokeWidth={1.75} />}
              message="Plan ahead for Eid, a wedding, or winter prep. Lumen calculates your weekly target and reminds you 30 days ahead."
              onAction={openCreate}
            />
          </Card>
        ) : (
          <View style={[styles.grid, isTablet ? styles.tabletGrid : undefined]}>
            {events.map((event) => {
              const eventDate = event.date.toDate();
              const metrics = computeEventSetAsideMetrics(
                eventDate,
                event.expectedCost,
                event.alreadySaved
              );

              return (
                <PressableScale
                  key={event.id}
                  accessibilityLabel={`Edit ${event.name}`}
                  onPress={() => openEdit(event)}
                  style={isTablet ? styles.tabletCardWrap : undefined}
                >
                  <Card>
                    <View style={styles.topRow}>
                      <View style={styles.meta}>
                        <Text
                          numberOfLines={1}
                          style={[
                            styles.eventName,
                            { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiBold },
                          ]}
                        >
                          {event.name}
                        </Text>
                        <Text
                          style={[
                            styles.dateText,
                            { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
                          ]}
                        >
                          {getDayKey(eventDate)} ·{' '}
                          {metrics.isPast
                            ? 'Date passed'
                            : `${metrics.weeksUntil} ${metrics.weeksUntil === 1 ? 'week' : 'weeks'} left`}
                        </Text>
                      </View>
                      <View
                        style={[
                          styles.weeklyPill,
                          {
                            backgroundColor: theme.colors.primarySoft,
                            borderColor: theme.colors.border,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.weeklyText,
                            { color: theme.colors.primary, fontFamily: theme.fontFamilies.uiBold },
                          ]}
                        >
                          {metrics.remainingMinor <= 0
                            ? 'Ready'
                            : `${fmt(metrics.weeklySetAsideMinor)}/wk`}
                        </Text>
                      </View>
                    </View>

                    <View style={[styles.track, { backgroundColor: theme.colors.surfaceSecondary }]}>
                      <View
                        style={[
                          styles.fill,
                          {
                            width: `${Math.round(metrics.progressRatio * 100)}%`,
                            backgroundColor: theme.colors.primary,
                          },
                        ]}
                      />
                    </View>

                    <View style={styles.statsRow}>
                      <Text
                        style={[
                          styles.statText,
                          { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiMedium },
                        ]}
                      >
                        Saved {fmt(event.alreadySaved)} of {fmt(event.expectedCost)}
                      </Text>
                      <Text
                        style={[
                          styles.statText,
                          { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold },
                        ]}
                      >
                        {metrics.remainingMinor > 0 ? `${fmt(metrics.remainingMinor)} left` : 'Funded'}
                      </Text>
                    </View>
                  </Card>
                </PressableScale>
              );
            })}
          </View>
        )}
      </ScrollView>

      <SeasonEventFormSheet
        currency={currency}
        editingEvent={editingEvent}
        onClose={() => setSheetOpen(false)}
        visible={sheetOpen}
      />
    </View>
  );
}

export default function SeasonPlannerScreen() {
  return (
    <ErrorBoundary routeName="SeasonPlanner">
      <SeasonPlannerContent />
    </ErrorBoundary>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  addBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: { padding: 16, gap: 14, paddingBottom: 36 },
  tabletScroll: { maxWidth: 1040, width: '100%', alignSelf: 'center', paddingHorizontal: 28 },
  grid: { gap: 12 },
  tabletGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  tabletCardWrap: { width: '48.8%' },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  meta: { flex: 1, gap: 2 },
  eventName: { fontSize: 16 },
  dateText: { fontSize: 12 },
  weeklyPill: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  weeklyText: { fontSize: 13, fontVariant: ['tabular-nums'] },
  track: { height: 7, borderRadius: 999, overflow: 'hidden', marginTop: 12 },
  fill: { height: '100%', borderRadius: 999 },
  statsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10,
  },
  statText: { fontSize: 12, fontVariant: ['tabular-nums'] },
});
