import { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { type CameraView, useCameraPermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import { ArrowLeft, RotateCcw } from 'lucide-react-native';

import {
  AppButton,
  Card,
  ErrorBoundary,
  GlassHeader,
  OfflinePill,
  PressableScale,
} from '@/components';
import { ConnectGeminiPrompt } from '@/features/ai-setup/ConnectGeminiPrompt';
import { GeminiPrivacyNoticeCard } from '@/features/ai-setup/GeminiPrivacyNoticeCard';
import { useCategories } from '@/features/categories/api';
import { useProfile } from '@/features/profile/api';
import { useBreakpoint } from '@/hooks/useBreakpoint';
import { mapToAiServiceError, useGeminiKeyStore, type ReceiptScanOutput } from '@/lib/ai';
import { hapticError, hapticLight, hapticSuccess } from '@/lib/haptics';
import { showToast } from '@/lib/toastStore';
import { useTheme } from '@/theme';
import { CURRENCY_MAP } from '@/types/finance';

import { compressReceiptImage } from './imageCompression';
import { analyzeReceiptImage } from './receiptApi';
import { ReceiptPreviewCard } from './ReceiptPreviewCard';
import { ScanCapturePane } from './ScanCapturePane';

function ReceiptScannerContent() {
  const { theme } = useTheme();
  const router = useRouter();
  const { isTablet } = useBreakpoint();
  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef<CameraView | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);

  const { categories } = useCategories();
  const { profile } = useProfile();
  const hasKey = useGeminiKeyStore((state) => state.hasKey);
  const privacyAck = useGeminiKeyStore((state) => state.privacyAck);
  const currency = CURRENCY_MAP[profile?.currency ?? 'INR'];

  const [previewUri, setPreviewUri] = useState<string | null>(null);
  const [lastCompressed, setLastCompressed] = useState<{ base64: string; mimeType: 'image/jpeg' } | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [result, setResult] = useState<ReceiptScanOutput | null>(null);

  useEffect(() => {
    return () => {
      cleanupRef.current?.();
    };
  }, []);

  const runOcr = useCallback(
    async (base64: string, mimeType: 'image/jpeg') => {
      setScanning(true);
      setScanError(null);
      setResult(null);
      try {
        const net = await NetInfo.fetch();
        if (net.isConnected === false || net.isInternetReachable === false) {
          void hapticError();
          setScanError(
            "You're offline. Internet is required for Gemini receipt OCR — use + Add Expense for manual entry."
          );
          return;
        }
        const extracted = await analyzeReceiptImage(base64, mimeType, categories);
        void hapticSuccess();
        setResult(extracted);
      } catch (error: unknown) {
        void hapticError();
        setScanError(mapToAiServiceError(error).message);
      } finally {
        setScanning(false);
      }
    },
    [categories]
  );

  const processUri = useCallback(
    async (uri: string) => {
      cleanupRef.current?.();
      setPreviewUri(uri);
      setScanning(true);
      setScanError(null);
      try {
        const compressed = await compressReceiptImage(uri);
        cleanupRef.current = compressed.cleanup;
        setPreviewUri(compressed.previewUri);
        setLastCompressed({ base64: compressed.base64, mimeType: compressed.mimeType });
        await runOcr(compressed.base64, compressed.mimeType);
      } catch (error: unknown) {
        void hapticError();
        setScanning(false);
        setScanError(mapToAiServiceError(error).message);
      }
    },
    [runOcr]
  );

  const handleCapture = useCallback(async () => {
    if (!cameraRef.current || scanning) return;
    void hapticLight();
    try {
      const photo = await cameraRef.current.takePictureAsync({ quality: 0.85, skipProcessing: false });
      if (photo?.uri) {
        await processUri(photo.uri);
      }
    } catch {
      void hapticError();
      showToast({ message: 'Could not capture photo — try gallery instead.', variant: 'danger' });
    }
  }, [processUri, scanning]);

  const handlePickGallery = useCallback(async () => {
    void hapticLight();
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.9,
      allowsEditing: false,
    });
    const asset = picked.assets?.[0];
    if (!picked.canceled && asset?.uri) {
      await processUri(asset.uri);
    }
  }, [processUri]);

  const handleRetake = useCallback(() => {
    cleanupRef.current?.();
    cleanupRef.current = null;
    setPreviewUri(null);
    setLastCompressed(null);
    setScanError(null);
    setResult(null);
  }, []);

  return (
    <View style={[styles.flex, { backgroundColor: theme.colors.bg }]}>
      <GlassHeader
        leftAction={
          <PressableScale accessibilityLabel="Close scanner" onPress={() => router.back()} style={styles.backBtn}>
            <ArrowLeft size={20} color={theme.colors.textPrimary} strokeWidth={1.75} />
          </PressableScale>
        }
        subtitle="AI reads receipts without storing photos"
        title="Scan Receipt"
      />
      <OfflinePill />

      <ScrollView
        contentContainerStyle={[styles.content, isTablet ? styles.tabletContent : undefined]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {!hasKey ? (
          <ConnectGeminiPrompt
            featureName="Receipt Scanning"
            onConnectPress={() => router.push('/connect-gemini')}
          />
        ) : !privacyAck ? (
          <GeminiPrivacyNoticeCard title="Before scanning receipts" />
        ) : (
          <View style={[styles.layout, isTablet ? styles.tabletLayout : undefined]}>
          <View style={[styles.resultCol, isTablet ? styles.tabletCol : undefined]}>
            <ScanCapturePane
              cameraRef={cameraRef}
              onCapture={() => void handleCapture()}
              onPickGallery={() => void handlePickGallery()}
              onRequestPermission={() => void requestPermission()}
              permissionGranted={Boolean(permission?.granted)}
              previewUri={previewUri}
              scanning={scanning}
            />
          </View>

          <View style={[styles.resultCol, isTablet ? styles.tabletCol : undefined]}>
            {scanError ? (
              <Card style={styles.errorCard}>
                <Text style={{ color: theme.colors.danger, fontFamily: theme.fontFamilies.uiSemiBold, fontSize: 15 }}>
                  {scanError}
                </Text>
                <View style={styles.errorActions}>
                  {lastCompressed ? (
                    <View style={styles.flex}>
                      <AppButton
                        icon={<RotateCcw size={16} color={theme.colors.onPrimary} strokeWidth={1.75} />}
                        label="Retry Scan"
                        onPress={() => void runOcr(lastCompressed.base64, lastCompressed.mimeType)}
                      />
                    </View>
                  ) : null}
                  <View style={styles.flex}>
                    <AppButton label="Retake" onPress={handleRetake} variant="secondary" />
                  </View>
                </View>
              </Card>
            ) : result ? (
              <ReceiptPreviewCard
                categories={categories}
                currency={currency}
                initialData={result}
                onRetake={handleRetake}
                onSaved={() => router.back()}
              />
            ) : !previewUri ? (
              <Card>
                <Text style={{ color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular, fontSize: 14, lineHeight: 20 }}>
                  Snap a clear photo of any bill or receipt. Lumen compresses it locally, extracts items and totals via Gemini AI, and discards the image immediately.
                </Text>
              </Card>
            ) : null}
          </View>
        </View>
        )}
      </ScrollView>
    </View>
  );
}

export default function ReceiptScannerScreen() {
  return (
    <ErrorBoundary routeName="ScanReceipt">
      <ReceiptScannerContent />
    </ErrorBoundary>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  backBtn: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  content: { padding: 16, gap: 16, paddingBottom: 48 },
  tabletContent: { paddingHorizontal: 28, maxWidth: 1080, width: '100%', alignSelf: 'center' },
  layout: { gap: 16 },
  tabletLayout: { flexDirection: 'row', alignItems: 'flex-start' },
  resultCol: { minWidth: 0, gap: 12 },
  tabletCol: { flex: 1, minWidth: 0 },
  errorCard: { gap: 12 },
  errorActions: { flexDirection: 'row', gap: 10 },
});
