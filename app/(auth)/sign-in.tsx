import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ErrorBoundary, LumenHorizontalLogo, OfflinePill } from '@/components';
import { SignInFormCard } from '@/features/auth/SignInFormCard';
import { useBreakpoint } from '@/hooks/useBreakpoint';
import { useTheme } from '@/theme';

function SignInContent() {
  const { theme } = useTheme();
  const { isTablet } = useBreakpoint();

  return (
    <SafeAreaView style={styles.flex}>
      <OfflinePill />
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.flex}
      >
        <ScrollView
          contentContainerStyle={[
            styles.scrollContent,
            isTablet ? styles.tabletScrollContent : undefined,
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={[styles.brandSection, isTablet ? styles.tabletBrand : undefined]}>
            <LumenHorizontalLogo markSize={34} wordSize={26} />
            <Text
              style={[
                styles.headline,
                { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiBold },
              ]}
            >
              Calm clarity for everyday money
            </Text>
            <Text
              style={[
                styles.subheadline,
                { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
              ]}
            >
              Track expenses effortlessly, stay ahead of budgets, and get focused insights from Luma AI — even offline.
            </Text>
          </View>

          <SignInFormCard isTablet={isTablet} />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export default function SignInScreen() {
  return (
    <ErrorBoundary routeName="Sign In">
      <SignInContent />
    </ErrorBoundary>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: 20,
    gap: 24,
  },
  tabletScrollContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 40,
    gap: 40,
  },
  brandSection: {
    gap: 12,
    alignItems: 'flex-start',
  },
  tabletBrand: {
    flex: 1,
    maxWidth: 380,
  },
  headline: {
    fontSize: 28,
    letterSpacing: -0.6,
    lineHeight: 34,
    marginTop: 6,
  },
  subheadline: {
    fontSize: 15,
    lineHeight: 22,
  },
});
