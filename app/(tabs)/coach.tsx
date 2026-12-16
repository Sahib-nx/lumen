import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Sparkles } from 'lucide-react-native';

import {
  Card,
  Chip,
  ErrorBoundary,
  GlassHeader,
  OfflinePill,
  Skeleton,
} from '@/components';
import { useTheme } from '@/theme';

function CoachTabContent() {
  const { theme } = useTheme();

  return (
    <View style={styles.flex}>
      <GlassHeader subtitle="Powered by Gemini AI" title="Coach" />
      <OfflinePill />

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <Card variant="hero">
          <View style={styles.coachHeader}>
            <Sparkles size={20} color={theme.colors.accent} strokeWidth={1.75} />
            <Text
              style={[
                styles.coachTitle,
                { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.displayBold },
              ]}
            >
              Lumen Financial Coach
            </Text>
          </View>
          <Text
            style={[
              styles.coachCopy,
              { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
            ]}
          >
            Conversational spending insights, anomaly alerts, and daily targets arrive here soon.
          </Text>
          <View style={styles.chips}>
            <Chip emoji="☕" label="Coffee check" />
            <Chip emoji="📊" label="Weekly recap" />
            <Chip emoji="🎯" label="Save ₹5k" />
          </View>
        </Card>

        <Card>
          <View style={styles.skeletons}>
            <Skeleton borderRadius={10} height={18} width="65%" />
            <Skeleton borderRadius={10} height={14} width="92%" />
            <Skeleton borderRadius={10} height={14} width="76%" />
          </View>
        </Card>
      </ScrollView>
    </View>
  );
}

export default function CoachTab() {
  return (
    <ErrorBoundary routeName="Coach">
      <CoachTabContent />
    </ErrorBoundary>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    gap: 16,
    paddingBottom: 32,
    maxWidth: 820,
    width: '100%',
    alignSelf: 'center',
  },
  coachHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  coachTitle: {
    fontSize: 20,
    letterSpacing: -0.4,
  },
  coachCopy: {
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 14,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  skeletons: {
    gap: 10,
  },
});
