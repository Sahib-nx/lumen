import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { BookOpen, BookOpenCheck, Database, FolderKanban, Landmark, LogOut, Moon, Palette, PieChart, Repeat, Smartphone, Sun, User } from 'lucide-react-native';

import { AppButton, type AppButtonState, Card, Chip, GlassHeader, OfflinePill, SyncingDot } from '@/components';
import { signOutUser } from '@/features/auth/api';
import { useAuthStore } from '@/features/auth/authStore';
import { BalancesSheet } from '@/features/home/BalancesSheet';
import { useProfile } from '@/features/profile/api';
import { AboutUpdateCard } from '@/features/settings/AboutUpdateCard';
import { AppLockSettingsCard } from '@/features/settings/AppLockSettingsCard';
import { DataPrivacySettingsCard } from '@/features/settings/DataPrivacySettingsCard';
import { GeminiSettingsCards } from '@/features/settings/GeminiSettingsCards';
import { LumaVoiceSettingsCard } from '@/features/settings/LumaVoiceSettingsCard';
import { NotificationsSettingsCard } from '@/features/settings/NotificationsSettingsCard';
import { seedStressTransactions } from '@/features/transactions/stressSeeder';
import { showToast } from '@/lib/toastStore';
import { formatCurrencyAmount } from '@/lib/utils/date';
import { useTheme, type ThemeMode } from '@/theme';
import { CURRENCY_MAP } from '@/types/finance';

const THEME_OPTIONS: readonly { mode: ThemeMode; label: string }[] = [
  { mode: 'system', label: 'System' },
  { mode: 'dark', label: 'Dark' },
  { mode: 'light', label: 'Light' },
];

export default function SettingsScreen() {
  const { theme, mode, setMode } = useTheme();
  const router = useRouter();
  const authUser = useAuthStore((state) => state.user);
  const { profile, hasPendingWrites } = useProfile();
  const [signOutState, setSignOutState] = useState<AppButtonState>('idle');
  const [seedState, setSeedState] = useState<AppButtonState>('idle');
  const [balancesOpen, setBalancesOpen] = useState(false);
  const appVersion = Constants.expoConfig?.version ?? '1.0.0';
  const currency = CURRENCY_MAP[profile?.currency ?? 'INR'];

  const handleSignOut = useCallback(async () => {
    setSignOutState('loading');
    try {
      await signOutUser();
      setSignOutState('success');
      showToast({ message: 'Signed out safely', variant: 'info' });
    } catch (error: unknown) {
      setSignOutState('error');
      showToast({
        message: error instanceof Error ? error.message : 'Could not sign out.',
        variant: 'danger',
      });
    }
  }, []);

  const handleSeedStress = useCallback(async () => {
    setSeedState('loading');
    try {
      await seedStressTransactions(1000);
      setSeedState('success');
      showToast({ message: 'Seeded 1,000 test transactions!', variant: 'success' });
    } catch (error: unknown) {
      setSeedState('error');
      showToast({
        message: error instanceof Error ? error.message : 'Could not seed test data.',
        variant: 'danger',
      });
    }
  }, []);

  return (
    <View style={[styles.flex, { backgroundColor: theme.colors.bg }]}>
      <GlassHeader rightAction={<SyncingDot visible={hasPendingWrites} />} subtitle="Preferences & Account" title="Settings" />
      <OfflinePill />

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <Card variant="default">
          <View style={styles.cardHeader}>
            <User size={20} color={theme.colors.primary} strokeWidth={1.75} />
            <Text maxFontSizeMultiplier={2} style={[styles.cardTitle, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold }]}>
              {profile?.name ?? authUser?.displayName ?? 'Lumen Account'}
            </Text>
          </View>
          <Text maxFontSizeMultiplier={2} style={[styles.cardSub, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular }]}>
            {authUser?.email ?? 'Signed in'} · Currency: {profile?.currency ?? 'INR'}
          </Text>
          <AppButton
            fullWidth
            icon={<LogOut size={16} color="#EAF2F0" strokeWidth={1.75} />}
            label="Sign Out"
            onPress={handleSignOut}
            onResetState={() => setSignOutState('idle')}
            state={signOutState}
            successLabel="Signed out"
            variant="danger"
          />
        </Card>

        <AppLockSettingsCard />

        <NotificationsSettingsCard />

        <GeminiSettingsCards />

        <LumaVoiceSettingsCard />

        <Card>
          <Text maxFontSizeMultiplier={2} style={[styles.cardTitle, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold }]}>
            Finance Configuration
          </Text>
          <Text maxFontSizeMultiplier={2} style={[styles.cardSub, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular }]}>
            Customize your categories, emojis, and monthly spending limits.
          </Text>
          <View style={styles.btnStack}>
            <AppButton
              fullWidth
              icon={<FolderKanban size={16} color={theme.colors.textPrimary} strokeWidth={1.75} />}
              label="Manage Categories"
              onPress={() => router.push('/settings/categories')}
              variant="secondary"
            />
            <AppButton
              fullWidth
              icon={<PieChart size={16} color={theme.colors.textPrimary} strokeWidth={1.75} />}
              label="Monthly Budgets"
              onPress={() => router.push('/settings/budgets')}
              variant="secondary"
            />
            <AppButton
              fullWidth
              icon={<Repeat size={16} color={theme.colors.textPrimary} strokeWidth={1.75} />}
              label="Recurring Bills & Income"
              onPress={() => router.push('/settings/recurring')}
              variant="secondary"
            />
            <AppButton
              fullWidth
              icon={<BookOpenCheck size={16} color={theme.colors.textPrimary} strokeWidth={1.75} />}
              label="Udhaar Book"
              onPress={() => router.push('/udhaar')}
              variant="secondary"
            />
            <AppButton
              fullWidth
              icon={<BookOpen size={16} color={theme.colors.textPrimary} strokeWidth={1.75} />}
              label="My Price Book"
              onPress={() => router.push('/price-book')}
              variant="secondary"
            />
            <AppButton
              fullWidth
              icon={<Landmark size={16} color={theme.colors.textPrimary} strokeWidth={1.75} />}
              label={
                profile?.balances
                  ? `Bank & Cash (${formatCurrencyAmount(profile.balances.bank + profile.balances.cash, currency.symbol, currency.minorMultiplier)})`
                  : 'Set Bank & Cash Balances'
              }
              onPress={() => setBalancesOpen(true)}
              variant="secondary"
            />
          </View>
        </Card>

        <DataPrivacySettingsCard />

        <Card>
          <View style={styles.cardHeader}>
            <Palette size={20} color={theme.colors.primary} strokeWidth={1.75} />
            <Text maxFontSizeMultiplier={2} style={[styles.cardTitle, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold }]}>
              Theme Mode
            </Text>
          </View>
          <Text maxFontSizeMultiplier={2} style={[styles.cardSub, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular }]}>
            Saved instantly to local MMKV storage.
          </Text>
          <View style={styles.chipRow}>
            {THEME_OPTIONS.map((option) => {
              const Icon = option.mode === 'dark' ? Moon : option.mode === 'light' ? Sun : Smartphone;
              return (
                <Chip
                  key={option.mode}
                  icon={<Icon size={15} color={mode === option.mode ? theme.colors.primary : theme.colors.textSecondary} strokeWidth={1.75} />}
                  label={option.label}
                  onPress={() => setMode(option.mode)}
                  selected={mode === option.mode}
                />
              );
            })}
          </View>
        </Card>

        {__DEV__ ? (
          <Card>
            <Text maxFontSizeMultiplier={2} style={[styles.cardTitle, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold }]}>
              Developer Tools
            </Text>
            <View style={styles.btnStack}>
              <AppButton fullWidth label="Open /dev/gallery" onPress={() => router.push('/dev/gallery')} variant="secondary" />
              <AppButton
                fullWidth
                label="Luma Live Usage Diagnostics"
                onPress={() => router.push('/dev/luma-live-diagnostics')}
                variant="secondary"
              />
              <AppButton
                fullWidth
                icon={<Database size={16} color={theme.colors.onPrimary} strokeWidth={1.75} />}
                label="Seed 1,000 Test Transactions"
                onPress={handleSeedStress}
                onResetState={() => setSeedState('idle')}
                state={seedState}
                successLabel="Seeded 1,000"
                variant="primary"
              />
            </View>
          </Card>
        ) : null}

        <AboutUpdateCard />

        <Text maxFontSizeMultiplier={2} style={[styles.versionText, { color: theme.colors.textMuted, fontFamily: theme.fontFamilies.uiMedium }]}>
          Lumen v{appVersion}
        </Text>
      </ScrollView>

      <BalancesSheet
        currency={currency}
        existingSetAt={profile?.balancesSetAt}
        initialBalances={profile?.balances}
        onClose={() => setBalancesOpen(false)}
        visible={balancesOpen}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  scrollContent: { padding: 16, gap: 16, paddingBottom: 32, maxWidth: 760, width: '100%', alignSelf: 'center' },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
  cardTitle: { fontSize: 16, marginBottom: 4 },
  cardSub: { fontSize: 14, lineHeight: 20, marginBottom: 14 },
  btnStack: { gap: 10 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  versionText: { fontSize: 12, textAlign: 'center', marginTop: 8 },
});
