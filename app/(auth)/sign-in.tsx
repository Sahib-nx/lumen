import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Sparkles } from 'lucide-react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ErrorBoundary, OfflinePill } from '@/components';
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
            <LinearGradient
              colors={[theme.colors.gradient[0], theme.colors.gradient[1]]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={[styles.logoTile, theme.shadows.primaryGlow]}
            >
              <Sparkles size={28} color="#F5F7FF" strokeWidth={1.75} />
            </LinearGradient>
            <Text
              style={[
                styles.headline,
                { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.displayBold },
              ]}
            >
              Welcome to Lumen
            </Text>
            <Text
              style={[
                styles.subheadline,
                { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
              ]}
            >
              Zero-effort expense tracking that syncs offline and remembers your habits.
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
    gap: 20,
  },
  tabletScrollContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 40,
    gap: 32,
  },
  brandSection: {
    gap: 10,
    alignItems: 'flex-start',
  },
  tabletBrand: {
    flex: 1,
    maxWidth: 380,
  },
  logoTile: {
    width: 60,
    height: 60,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headline: {
    fontSize: 32,
    letterSpacing: -0.5,
  },
  subheadline: {
    fontSize: 15,
    lineHeight: 22,
  },
});
