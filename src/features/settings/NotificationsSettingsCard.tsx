import { useMemo, useState } from 'react';
import { Bell, Minus, Plus, Send } from 'lucide-react-native';
import { StyleSheet, Text, View } from 'react-native';

import { AppButton, type AppButtonState, Card, Chip, PressableScale } from '@/components';
import { useBudgets } from '@/features/budgets/api';
import { useThirtyDayBudget } from '@/features/budgets/useThirtyDayBudget';
import { useCategories } from '@/features/categories/api';
import { useProfile } from '@/features/profile/api';
import {
  buildDailyPulseMessage,
  disableDailyPulse,
  getDailyPulseConfig,
  scheduleDailyPulse,
  sendTestDailyPulse,
} from '@/lib/notifications/dailyPulse';
import { showToast } from '@/lib/toastStore';
import { getMonthKey } from '@/lib/utils/date';
import { useTheme } from '@/theme';
import { CURRENCY_MAP } from '@/types/finance';

function formatClock(hour: number, minute: number): string {
  const period = hour >= 12 ? 'PM' : 'AM';
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${h12}:${String(minute).padStart(2, '0')} ${period}`;
}

export function NotificationsSettingsCard() {
  const { theme } = useTheme();
  const currentMonth = useMemo(() => getMonthKey(), []);
  const { profile, loading: profileLoading } = useProfile();
  const { budgets } = useBudgets(currentMonth);
  const { categories } = useCategories();
  const { metrics } = useThirtyDayBudget({ profile, profileLoading, budgets });

  const [config, setConfig] = useState(() => getDailyPulseConfig());
  const [saveState, setSaveState] = useState<AppButtonState>('idle');
  const [testState, setTestState] = useState<AppButtonState>('idle');

  const currency = CURRENCY_MAP[profile?.currency ?? 'INR'];
  const pulseMessage = useMemo(
    () =>
      buildDailyPulseMessage({
        metrics,
        currency,
        categories,
        budgets,
      }),
    [budgets, categories, currency, metrics]
  );

  const handleToggleEnabled = async (enable: boolean) => {
    setSaveState('loading');
    try {
      if (!enable) {
        const next = await disableDailyPulse();
        setConfig(next);
        setSaveState('success');
        showToast({ message: 'Daily Money Pulse turned off', variant: 'info' });
        return;
      }
      const next = await scheduleDailyPulse({
        hour: config.hour,
        minute: config.minute,
        title: pulseMessage.title,
        body: pulseMessage.body,
        contentHash: pulseMessage.contentHash,
      });
      setConfig(next);
      setSaveState('success');
      showToast({
        message: `Daily Pulse scheduled for ${formatClock(next.hour, next.minute)}`,
        variant: 'success',
      });
    } catch (error: unknown) {
      setSaveState('error');
      showToast({
        message: error instanceof Error ? error.message : 'Unable to update Daily Pulse.',
        variant: 'danger',
      });
    } finally {
      setTimeout(() => setSaveState('idle'), 900);
    }
  };

  const adjustTime = (deltaMinutes: number) => {
    const total = (config.hour * 60 + config.minute + deltaMinutes + 24 * 60) % (24 * 60);
    const nextHour = Math.floor(total / 60);
    const nextMinute = total % 60;
    setConfig((prev) => ({ ...prev, hour: nextHour, minute: nextMinute }));
  };

  const handleSaveTime = () => void handleToggleEnabled(true);

  const handleSendTest = async () => {
    setTestState('loading');
    try {
      await sendTestDailyPulse(pulseMessage.title, pulseMessage.body);
      setTestState('success');
      showToast({ message: 'Test pulse will arrive in ~2 seconds', variant: 'success' });
    } catch (error: unknown) {
      setTestState('error');
      showToast({
        message: error instanceof Error ? error.message : 'Notification permission required.',
        variant: 'danger',
      });
    } finally {
      setTimeout(() => setTestState('idle'), 900);
    }
  };

  return (
    <Card>
      <View style={styles.headerRow}>
        <Bell color={theme.colors.primary} size={20} strokeWidth={1.75} />
        <Text
          style={[
            styles.title,
            { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold },
          ]}
        >
          Daily Money Pulse
        </Text>
      </View>

      <Text
        style={[
          styles.subtext,
          { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
        ]}
      >
        Daily 9:00 AM check-in with your 30-day allowance, cycle spending, and a tip tailored to your habits. Note: some Android OEM battery savers may delay best-effort alarms by a few minutes.
      </Text>

      <View style={styles.chipRow}>
        <Chip
          label="Daily Pulse On"
          onPress={() => void handleToggleEnabled(true)}
          selected={config.enabled}
        />
        <Chip
          label="Paused"
          onPress={() => void handleToggleEnabled(false)}
          selected={!config.enabled}
        />
      </View>

      <View style={styles.timeRow}>
        <Text
          style={[
            styles.timeLabel,
            { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiMedium },
          ]}
        >
          Reminder time
        </Text>
        <View style={styles.stepper}>
          <PressableScale
            accessibilityLabel="Earlier by 30 minutes"
            haptic="selection"
            onPress={() => adjustTime(-30)}
            style={[
              styles.stepBtn,
              { borderColor: theme.colors.border, backgroundColor: theme.colors.surfaceSecondary },
            ]}
          >
            <Minus color={theme.colors.textPrimary} size={16} strokeWidth={1.75} />
          </PressableScale>
          <Text
            style={[
              styles.clockText,
              { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.displayBold },
            ]}
          >
            {formatClock(config.hour, config.minute)}
          </Text>
          <PressableScale
            accessibilityLabel="Later by 30 minutes"
            haptic="selection"
            onPress={() => adjustTime(30)}
            style={[
              styles.stepBtn,
              { borderColor: theme.colors.border, backgroundColor: theme.colors.surfaceSecondary },
            ]}
          >
            <Plus color={theme.colors.textPrimary} size={16} strokeWidth={1.75} />
          </PressableScale>
        </View>
      </View>

      <View style={styles.actions}>
        <View style={styles.flex}>
          <AppButton
            fullWidth
            label={config.enabled ? 'Update Time' : 'Enable Pulse'}
            onPress={handleSaveTime}
            state={saveState}
            successLabel="Saved"
            variant="primary"
          />
        </View>
        <View style={styles.flex}>
          <AppButton
            fullWidth
            icon={<Send color={theme.colors.textPrimary} size={15} strokeWidth={1.75} />}
            label="Test Pulse"
            onPress={() => void handleSendTest()}
            state={testState}
            successLabel="Sent"
            variant="secondary"
          />
        </View>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 6 },
  title: { fontSize: 16 },
  subtext: { fontSize: 13, lineHeight: 19, marginBottom: 12 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  timeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  timeLabel: { fontSize: 13 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  stepBtn: {
    width: 48,
    height: 48,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  clockText: {
    fontSize: 15,
    minWidth: 74,
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  actions: { flexDirection: 'row', gap: 10 },
  flex: { flex: 1, minWidth: 0 },
});
