import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Camera, Check, Mic, Sparkles, WifiOff } from 'lucide-react-native';

import { AppButton, Card, PressableScale } from '@/components';
import { useTheme } from '@/theme';
import { CURRENCY_LIST, type CurrencyCode, type CurrencyMeta } from '@/types/finance';

export function WelcomeSlide({ width, onNext }: { width: number; onNext: () => void }) {
  const { theme } = useTheme();

  const highlights = [
    { icon: Sparkles, title: 'One-sentence logging', body: 'Type "coffee 180" and AI handles category & merchant.' },
    { icon: Mic, title: 'Voice & natural input', body: 'Speak expenses on the move without filling forms.' },
    { icon: Camera, title: 'Instant receipt scan', body: 'Snap a bill and confirm with one tap.' },
    { icon: WifiOff, title: 'Works offline everywhere', body: 'Cached locally and synced automatically later.' },
  ];

  return (
    <ScrollView
      contentContainerStyle={styles.slideScroll}
      showsVerticalScrollIndicator={false}
      style={{ width }}
    >
      <View style={styles.slideInner}>
        <LinearGradient
          colors={[theme.colors.gradient[0], theme.colors.gradient[1]]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[styles.heroBadge, theme.shadows.primaryGlow]}
        >
          <Sparkles size={30} color="#F5F7FF" strokeWidth={1.75} />
        </LinearGradient>

        <Text style={[styles.title, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.displayBold }]}>
          Your money, on autopilot
        </Text>
        <Text style={[styles.subtitle, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular }]}>
          Lumen turns quick notes, voice, and receipts into calm, clear spending awareness.
        </Text>

        <Card style={styles.card}>
          <View style={styles.featureList}>
            {highlights.map((item) => {
              const Icon = item.icon;
              return (
                <View key={item.title} style={styles.featureRow}>
                  <View style={[styles.featureIcon, { backgroundColor: 'rgba(124, 92, 255, 0.16)' }]}>
                    <Icon size={18} color={theme.colors.accent} strokeWidth={1.75} />
                  </View>
                  <View style={styles.featureCopy}>
                    <Text style={[styles.featureTitle, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold }]}>
                      {item.title}
                    </Text>
                    <Text style={[styles.featureBody, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular }]}>
                      {item.body}
                    </Text>
                  </View>
                </View>
              );
            })}
          </View>
        </Card>

        <AppButton fullWidth label="Choose Currency" onPress={onNext} variant="primary" />
      </View>
    </ScrollView>
  );
}

export function CurrencySlide({
  width,
  selectedCurrency,
  onSelectCurrency,
  onNext,
}: {
  width: number;
  selectedCurrency: CurrencyCode;
  onSelectCurrency: (currency: CurrencyCode) => void;
  onNext: () => void;
}) {
  const { theme } = useTheme();

  return (
    <ScrollView
      contentContainerStyle={styles.slideScroll}
      showsVerticalScrollIndicator={false}
      style={{ width }}
    >
      <View style={styles.slideInner}>
        <Text style={[styles.title, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.displayBold }]}>
          Pick your currency
        </Text>
        <Text style={[styles.subtitle, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular }]}>
          All amounts and budgets will display in your home currency. You can change this anytime.
        </Text>

        <View style={styles.currencyGrid}>
          {CURRENCY_LIST.map((item: CurrencyMeta) => {
            const active = item.code === selectedCurrency;
            return (
              <View key={item.code} style={styles.currencyCell}>
                <PressableScale
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  haptic="selection"
                  onPress={() => onSelectCurrency(item.code)}
                  style={[
                    styles.currencyCard,
                    {
                      backgroundColor: active ? 'rgba(124, 92, 255, 0.18)' : theme.colors.glass,
                      borderColor: active ? theme.colors.primary : theme.colors.glassBorder,
                      borderRadius: theme.radius.button,
                    },
                  ]}
                >
                  <View style={styles.currencyTop}>
                    <Text style={[styles.currencySymbol, { color: theme.colors.accent, fontFamily: theme.fontFamilies.displayBold }]}>
                      {item.symbol}
                    </Text>
                    {active ? <Check size={16} color={theme.colors.accent} strokeWidth={1.75} /> : null}
                  </View>
                  <Text style={[styles.currencyCode, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold }]}>
                    {item.code}
                  </Text>
                  <Text numberOfLines={1} style={[styles.currencyName, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular }]}>
                    {item.name}
                  </Text>
                </PressableScale>
              </View>
            );
          })}
        </View>

        <AppButton fullWidth label="Set Income & Budget" onPress={onNext} variant="primary" />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  slideScroll: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 20, paddingVertical: 20 },
  slideInner: { width: '100%', maxWidth: 560, alignSelf: 'center', gap: 16 },
  heroBadge: { width: 64, height: 64, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 32, letterSpacing: -0.5 },
  subtitle: { fontSize: 15, lineHeight: 22 },
  card: { width: '100%' },
  featureList: { gap: 14 },
  featureRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  featureIcon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  featureCopy: { flex: 1, gap: 2 },
  featureTitle: { fontSize: 15 },
  featureBody: { fontSize: 13, lineHeight: 18 },
  currencyGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  currencyCell: { width: '48%', flexGrow: 1 },
  currencyCard: { minHeight: 86, borderWidth: 1, padding: 14, justifyContent: 'space-between', gap: 4 },
  currencyTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  currencySymbol: { fontSize: 22 },
  currencyCode: { fontSize: 15 },
  currencyName: { fontSize: 12 },
});
