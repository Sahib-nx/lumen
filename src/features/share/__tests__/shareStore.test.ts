import { redirectSystemPath } from '@/../app/+native-intent';
import {
  deleteTempSharedFile,
  extractSharedImageFile,
  normalizeSharedFileUri,
  usePendingShareStore,
} from '@/features/share/shareStore';

const mockDelete = jest.fn();
let mockExists = true;

jest.mock('expo-file-system', () => ({
  Paths: { cache: { uri: 'file:///data/user/0/com.sahib.lumen/cache/' } },
  File: jest.fn().mockImplementation((uri: string) => ({
    uri,
    exists: mockExists,
    delete: mockDelete,
  })),
}));

describe('Phase 13A share-intent image handling', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockExists = true;
    usePendingShareStore.setState({ pendingImage: null });
  });

  test('normalizes file URIs and extracts image files while ignoring non-images', () => {
    expect(normalizeSharedFileUri('/data/user/0/com.sahib.lumen/cache/shot.png')).toBe(
      'file:///data/user/0/com.sahib.lumen/cache/shot.png'
    );
    expect(normalizeSharedFileUri('content://media/external/images/123')).toBe(
      'content://media/external/images/123'
    );

    const nonImage = extractSharedImageFile({
      type: 'file',
      text: null,
      webUrl: null,
      files: [
        {
          path: 'file:///data/user/0/com.sahib.lumen/cache/doc.pdf',
          fileName: 'doc.pdf',
          mimeType: 'application/pdf',
          size: 1000,
          width: null,
          height: null,
          duration: null,
        },
      ],
    });
    expect(nonImage).toBeNull();

    const image = extractSharedImageFile({
      type: 'media',
      text: null,
      webUrl: null,
      files: [
        {
          path: '/data/user/0/com.sahib.lumen/cache/upi_receipt.png',
          fileName: 'upi_receipt.png',
          mimeType: 'image/png',
          size: 204800,
          width: 1080,
          height: 2400,
          duration: null,
        },
      ],
    });
    expect(image).toEqual({
      uri: 'file:///data/user/0/com.sahib.lumen/cache/upi_receipt.png',
      fileName: 'upi_receipt.png',
      mimeType: 'image/png',
      width: 1080,
      height: 2400,
    });
  });

  test('deletes only temporary cached files on cancel and preserves non-cache URIs', () => {
    expect(deleteTempSharedFile('content://media/external/images/1')).toBe(false);
    expect(deleteTempSharedFile('file:///storage/emulated/0/Pictures/photo.jpg')).toBe(false);
    expect(mockDelete).not.toHaveBeenCalled();

    expect(
      deleteTempSharedFile('file:///data/user/0/com.sahib.lumen/cache/IMG_1234.png')
    ).toBe(true);
    expect(mockDelete).toHaveBeenCalledTimes(1);
  });

  test('store keeps shared image until cleared and cleans up overwritten temp files', () => {
    const first = {
      uri: 'file:///data/user/0/com.sahib.lumen/cache/first.png',
      fileName: 'first.png',
      mimeType: 'image/png',
      width: 100,
      height: 100,
    };
    const second = {
      uri: 'file:///data/user/0/com.sahib.lumen/cache/second.png',
      fileName: 'second.png',
      mimeType: 'image/png',
      width: 200,
      height: 200,
    };

    usePendingShareStore.getState().setPendingImage(first);
    expect(usePendingShareStore.getState().pendingImage?.uri).toBe(first.uri);

    usePendingShareStore.getState().setPendingImage(second);
    expect(mockDelete).toHaveBeenCalledTimes(1);
    expect(usePendingShareStore.getState().pendingImage?.uri).toBe(second.uri);

    usePendingShareStore.getState().clearPendingImage();
    expect(usePendingShareStore.getState().pendingImage).toBeNull();
  });

  test('redirects share-intent dataUrl deep links to root', () => {
    expect(redirectSystemPath({ path: 'lumen://dataUrl=lumenShareKey', initial: true })).toBe('/');
    expect(redirectSystemPath({ path: '/purchase-check', initial: false })).toBe('/purchase-check');
  });
});
