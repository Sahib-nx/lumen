import { useCallback, useRef, useState, type ComponentRef } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { type AppButtonState, ErrorBoundary, PressableScale } from '@/components';
import { useAuthStore } from '@/features/auth/authStore';
import { BudgetSlide } from '@/features/onboarding/BudgetSlide';
import { GeminiOptionalSlide } from '@/features/onboarding/GeminiOptionalSlide';
import { CurrencySlide, WelcomeSlide } from '@/features/onboarding/OnboardingSlides';
import { saveOnboardingProfile } from '@/features/profile/api';
import { toMinorUnits } from '@/lib/utils/date';
import { useTheme } from '@/theme';
import { CURRENCY_MAP, type CurrencyCode } from '@/types/finance';

const TOTAL_SLIDES = 4;

function OnboardingContent() {
  const { theme } = useTheme();
  const router = useRouter();
  const authUser = useAuthStore((state) => state.user);
  const scrollRef = useRef<ComponentRef<typeof ScrollView> | null>(null);

  const [containerWidth, setContainerWidth] = useState(0);
  const [activeIndex, setActiveIndex] = useState(0);
  const [currency, setCurrency] = useState<CurrencyCode>('INR');
  const [name, setName] = useState(
    authUser?.displayName ?? authUser?.email?.split('@')[0] ?? 'Friend'
  );
  const [incomeText, setIncomeText] = useState('50000');
  const [budgetText, setBudgetText] = useState('28000');
  const [saveState, setSaveState] = useState<AppButtonState>('idle');
  const [saveError, setSaveError] = useState<string | undefined>(undefined);

  const currencyMeta = CURRENCY_MAP[currency];

  const handleLayout = useCallback((event: LayoutChangeEvent) => {
    const measured = Math.round(event.nativeEvent.layout.width);
    if (measured > 0) {
      setContainerWidth(measured);
    }
  }, []);

  const goToSlide = useCallback(
    (index: number) => {
      const clamped = Math.max(0, Math.min(TOTAL_SLIDES - 1, index));
      setActiveIndex(clamped);
      if (containerWidth > 0) {
        scrollRef.current?.scrollTo({ x: clamped * containerWidth, animated: true });
      }
    },
    [containerWidth]
  );

  const handleMomentumEnd = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (containerWidth <= 0) {
        return;
      }
      const nextIndex = Math.round(event.nativeEvent.contentOffset.x / containerWidth);
      setActiveIndex(Math.max(0, Math.min(TOTAL_SLIDES - 1, nextIndex)));
    },
    [containerWidth]
  );

  const handleComplete = useCallback(
    async (isSkip = false) => {
      setSaveError(undefined);
      setSaveState('loading');
      try {
        const multiplier = currencyMeta.minorMultiplier;
        await saveOnboardingProfile({
          name,
          currency,
          monthlyIncome: isSkip ? 0 : toMinorUnits(incomeText, multiplier),
          monthlyBudgetLimit: isSkip ? 0 : toMinorUnits(budgetText, multiplier),
        });
        setSaveState('success');
        router.replace('/(tabs)');
      } catch (error: unknown) {
        setSaveError(error instanceof Error ? error.message : 'Could not save profile.');
        setSaveState('error');
      }
    },
    [budgetText, currency, currencyMeta.minorMultiplier, incomeText, name, router]
  );

  return (
    <SafeAreaView style={styles.flex} onLayout={handleLayout}>
      <View style={styles.topBar}>
        <View style={styles.dotsRow}>
          {[0, 1, 2, 3].map((index) => {
            const active = index === activeIndex;
            return (
              <View
                key={index}
                style={[
                  styles.dot,
                  {
                    width: active ? 24 : 8,
                    backgroundColor: active ? theme.colors.primary : theme.colors.border,
                  },
                ]}
              />
            );
          })}
        </View>

        <PressableScale
          accessibilityLabel="Skip onboarding"
          haptic="selection"
          onPress={() => void handleComplete(true)}
          style={styles.skipBtn}
        >
          <Text style={{ color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiSemiBold, fontSize: 14 }}>
            Skip
          </Text>
        </PressableScale>
      </View>

      {containerWidth > 0 ? (
        <ScrollView
          ref={scrollRef}
          horizontal
          onMomentumScrollEnd={handleMomentumEnd}
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          style={styles.flex}
        >
          <WelcomeSlide onNext={() => goToSlide(1)} width={containerWidth} />
          <CurrencySlide
            onNext={() => goToSlide(2)}
            onSelectCurrency={setCurrency}
            selectedCurrency={currency}
            width={containerWidth}
          />
          <BudgetSlide
            budgetText={budgetText}
            currencyMeta={currencyMeta}
            error={saveError}
            incomeText={incomeText}
            name={name}
            onChangeBudget={setBudgetText}
            onChangeIncome={setIncomeText}
            onChangeName={setName}
            onFinish={() => goToSlide(3)}
            saveState="idle"
            width={containerWidth}
          />
          <GeminiOptionalSlide
            error={saveError}
            onFinish={() => void handleComplete(false)}
            saveState={saveState}
            width={containerWidth}
          />
        </ScrollView>
      ) : null}
    </SafeAreaView>
  );
}

export default function OnboardingScreen() {
  return (
    <ErrorBoundary routeName="Onboarding">
      <OnboardingContent />
    </ErrorBoundary>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 8,
    minHeight: 52,
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  dot: {
    height: 8,
    borderRadius: 999,
  },
  skipBtn: {
    minHeight: 48,
    minWidth: 56,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
});
