import { useEffect, type RefObject } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { CameraView } from 'expo-camera';
import { Image } from 'expo-image';
import { Camera, Image as ImageIcon } from 'lucide-react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import { AppButton } from '@/components';
import { useTheme } from '@/theme';

export interface ScanCapturePaneProps {
  cameraRef: RefObject<CameraView | null>;
  permissionGranted: boolean;
  previewUri: string | null;
  scanning: boolean;
  onRequestPermission: () => void;
  onCapture: () => void;
  onPickGallery: () => void;
}

export function ScanCapturePane({
  cameraRef,
  permissionGranted,
  previewUri,
  scanning,
  onRequestPermission,
  onCapture,
  onPickGallery,
}: ScanCapturePaneProps) {
  const { theme } = useTheme();
  const reducedMotion = useReducedMotion();
  const sweepProgress = useSharedValue(0);

  useEffect(() => {
    if (!scanning || reducedMotion) {
      cancelAnimation(sweepProgress);
      sweepProgress.set(0);
      return;
    }
    sweepProgress.set(
      withRepeat(
        withSequence(withTiming(1, { duration: 1100 }), withTiming(0, { duration: 1100 })),
        -1
      )
    );
  }, [reducedMotion, scanning, sweepProgress]);

  const sweepStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: sweepProgress.value * 250 }],
  }));

  return (
    <View style={styles.col}>
      {previewUri ? (
        <View style={[styles.previewFrame, { borderColor: theme.colors.border }]}>
          <Image
            cachePolicy="memory-disk"
            contentFit="cover"
            source={{ uri: previewUri }}
            style={styles.previewImg}
          />
          {scanning ? (
            <View style={[StyleSheet.absoluteFill, styles.scanOverlay]}>
              <Animated.View style={[styles.scanBeamWrap, sweepStyle]}>
                <View style={[styles.scanBeam, { backgroundColor: theme.colors.aiYellow }]} />
              </Animated.View>
              <View style={[styles.scanningBadge, { backgroundColor: theme.colors.surface }]}>
                <Text
                  style={{
                    color: theme.colors.textPrimary,
                    fontFamily: theme.fontFamilies.uiSemiBold,
                    fontSize: 13,
                  }}
                >
                  Reading receipt…
                </Text>
              </View>
            </View>
          ) : null}
        </View>
      ) : (
        <View
          style={[
            styles.cameraFrame,
            { borderColor: theme.colors.border, backgroundColor: theme.colors.surface },
          ]}
        >
          {permissionGranted ? (
            <CameraView facing="back" ref={cameraRef} style={styles.camera} />
          ) : (
            <View style={styles.permBox}>
              <Camera size={30} color={theme.colors.primary} strokeWidth={1.75} />
              <Text
                style={[
                  styles.permText,
                  { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
                ]}
              >
                Allow camera access to snap receipts or pick from your gallery.
              </Text>
              <AppButton label="Enable Camera" onPress={onRequestPermission} variant="secondary" />
            </View>
          )}
        </View>
      )}

      {!previewUri ? (
        <View style={styles.captureControls}>
          <View style={styles.galleryWrap}>
            <AppButton
              icon={<ImageIcon size={17} color={theme.colors.textPrimary} strokeWidth={1.75} />}
              label="Gallery"
              onPress={onPickGallery}
              variant="secondary"
            />
          </View>
          {permissionGranted ? (
            <View style={styles.shutterWrap}>
              <AppButton
                icon={<Camera size={18} color={theme.colors.onPrimary} strokeWidth={1.75} />}
                label="Snap Receipt"
                onPress={onCapture}
              />
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  col: { gap: 12, minWidth: 0 },
  cameraFrame: { height: 320, borderRadius: 24, borderWidth: 1, overflow: 'hidden' },
  camera: { flex: 1 },
  permBox: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 14 },
  permText: { fontSize: 14, textAlign: 'center', lineHeight: 20 },
  previewFrame: { height: 300, borderRadius: 24, borderWidth: 1, overflow: 'hidden', position: 'relative' },
  previewImg: { width: '100%', height: '100%' },
  scanOverlay: {
    backgroundColor: 'rgba(11, 8, 32, 0.35)',
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingBottom: 16,
  },
  scanBeamWrap: { position: 'absolute', top: 12, left: 0, right: 0 },
  scanBeam: { height: 4 },
  scanningBadge: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 99 },
  captureControls: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  galleryWrap: { flex: 1, minWidth: 112 },
  shutterWrap: { flex: 2, minWidth: 140 },
});
