import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

const MAX_RECEIPT_WIDTH = 1280;
const RECEIPT_JPEG_QUALITY = 0.7;

export interface CompressedReceiptImage {
  previewUri: string;
  base64: string;
  mimeType: 'image/jpeg';
  cleanup: () => void;
}

/**
 * Resizes receipt photo to <= 1280px width at JPEG ~0.7 and reads inline base64 without storing permanently.
 */
export async function compressReceiptImage(sourceUri: string): Promise<CompressedReceiptImage> {
  const context = ImageManipulator.manipulate(sourceUri);
  context.resize({ width: MAX_RECEIPT_WIDTH });

  const imageRef = await context.renderAsync();
  try {
    const saved = await imageRef.saveAsync({
      format: SaveFormat.JPEG,
      compress: RECEIPT_JPEG_QUALITY,
    });

    const tempFile = new File(saved.uri);
    const base64 = await tempFile.base64();

    return {
      previewUri: saved.uri,
      base64,
      mimeType: 'image/jpeg',
      cleanup: () => {
        try {
          if (tempFile.exists) {
            tempFile.delete();
          }
        } catch {
          // Best-effort temp cache cleanup.
        }
      },
    };
  } finally {
    imageRef.release();
    context.release();
  }
}
