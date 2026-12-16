import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ArrowLeft, Moon, Sun } from 'lucide-react-native';

import {
  AppButton,
  BottomSheet,
  ErrorBoundary,
  GlassHeader,
  PressableScale,
} from '@/components';
import { GalleryInputsSection } from '@/features/gallery/GalleryInputsSection';
import { GalleryOverviewSection } from '@/features/gallery/GallerySections';
import { useBreakpoint } from '@/hooks/useBreakpoint';
import { showToast } from '@/lib/toastStore';
import { useTheme } from '@/theme';

function GalleryContent() {
  const { theme, setMode } = useTheme();
  const { isTablet } = useBreakpoint();
  const router = useRouter();
  const [sheetOpen, setSheetOpen] = useState(false);

  return (
    <View style={[styles.flex, { backgroundColor: theme.colors.bg }]}>
      <GlassHeader
        leftAction={
          <PressableScale
            accessibilityLabel="Go back"
            onPress={() => router.back()}
            style={styles.headerBtn}
          >
            <ArrowLeft size={20} color={theme.colors.textPrimary} strokeWidth={1.75} />
          </PressableScale>
        }
        rightAction={
          <PressableScale
            accessibilityLabel="Toggle dark or light theme"
            onPress={() => setMode(theme.isDark ? 'light' : 'dark')}
            style={styles.headerBtn}
          >
            {theme.isDark ? (
              <Sun size={20} color={theme.colors.accent} strokeWidth={1.75} />
            ) : (
              <Moon size={20} color={theme.colors.primary} strokeWidth={1.75} />
            )}
          </PressableScale>
        }
        subtitle="/dev/gallery"
        title="Lumen Design System"
      />

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <View style={[styles.columns, isTablet ? styles.tabletColumns : undefined]}>
          <View style={[styles.col, isTablet ? styles.tabletCol : undefined]}>
            <GalleryOverviewSection onOpenSheet={() => setSheetOpen(true)} />
          </View>
          <View style={[styles.col, isTablet ? styles.tabletCol : undefined]}>
            <GalleryInputsSection />
          </View>
        </View>
      </ScrollView>

      <BottomSheet
        onClose={() => setSheetOpen(false)}
        title="Gesture BottomSheet"
        visible={sheetOpen}
      >
        <Text
          style={[
            styles.sheetText,
            { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
          ]}
        >
          Drag the handle downward or tap the backdrop to dismiss. Built with Gesture Handler,
          Reanimated springs, and clean Lumen tokens.
        </Text>
        <AppButton
          fullWidth
          label="Confirm & Show Toast"
          onPress={() => {
            setSheetOpen(false);
            showToast({ message: 'BottomSheet action completed', variant: 'success' });
          }}
          variant="primary"
        />
      </BottomSheet>
    </View>
  );
}

export default function DevGalleryScreen() {
  return (
    <ErrorBoundary routeName="UI Gallery">
      <GalleryContent />
    </ErrorBoundary>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  headerBtn: {
    minHeight: 48,
    minWidth: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 40,
  },
  columns: {
    gap: 16,
  },
  tabletColumns: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  col: {
    minWidth: 0,
  },
  tabletCol: {
    flex: 1,
    minWidth: 0,
  },
  sheetText: {
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 8,
  },
});
