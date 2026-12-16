import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { EnvValidationIssue } from '../lib/env';

interface EnvConfigErrorScreenProps {
  title?: string;
  subtitle?: string;
  issues: EnvValidationIssue[];
}

export function EnvConfigErrorScreen({
  title = 'Firebase Configuration Missing',
  subtitle = 'Lumen could not start because required environment variables are missing or invalid.',
  issues,
}: EnvConfigErrorScreenProps) {
  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.card}>
          <View style={styles.badge}>
            <Text style={styles.badgeText}>DEVELOPER CONFIG ERROR</Text>
          </View>

          <Text style={styles.title}>{title}</Text>
          <Text style={styles.subtitle}>{subtitle}</Text>

          <View style={styles.section}>
            <Text style={styles.sectionLabel}>MISSING OR INVALID VARIABLES</Text>
            {issues.map((issue, index) => (
              <View key={`${issue.key}-${index}`} style={styles.issueRow}>
                <Text style={styles.issueKey}>{issue.key}</Text>
                <Text style={styles.issueMessage}>{issue.message}</Text>
              </View>
            ))}
          </View>

          <View style={styles.section}>
            <Text style={styles.sectionLabel}>HOW TO FIX</Text>
            <Text style={styles.stepText}>1. Copy the template file: cp .env.example .env</Text>
            <Text style={styles.stepText}>
              2. Fill in your EXPO_PUBLIC_FIREBASE_* values from Firebase Console.
            </Text>
            <Text style={styles.stepText}>
              3. Place google-services.json in the project root for Android native builds.
            </Text>
            <Text style={styles.stepText}>
              4. Restart Metro with a clean cache: npx expo start -c
            </Text>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#0B0820',
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  card: {
    width: '100%',
    maxWidth: 560,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderColor: 'rgba(255,255,255,0.10)',
    borderWidth: 1,
    borderRadius: 24,
    padding: 24,
    gap: 16,
  },
  badge: {
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(248,113,113,0.15)',
    borderColor: 'rgba(248,113,113,0.35)',
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  badgeText: {
    color: '#F87171',
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.6,
  },
  title: {
    color: '#F5F7FF',
    fontSize: 28,
    fontWeight: '700',
    letterSpacing: -0.5,
  },
  subtitle: {
    color: '#A7AEDB',
    fontSize: 14,
    lineHeight: 20,
  },
  section: {
    gap: 8,
    marginTop: 4,
  },
  sectionLabel: {
    color: '#5E6596',
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.8,
  },
  issueRow: {
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderColor: 'rgba(248,113,113,0.28)',
    borderWidth: 1,
    borderRadius: 16,
    padding: 12,
    gap: 4,
  },
  issueKey: {
    color: '#22D3EE',
    fontSize: 14,
    fontWeight: '600',
  },
  issueMessage: {
    color: '#F5F7FF',
    fontSize: 12,
  },
  stepText: {
    color: '#A7AEDB',
    fontSize: 14,
    lineHeight: 20,
  },
});
