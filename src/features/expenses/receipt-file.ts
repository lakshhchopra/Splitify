import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';

const MAX_BYTES = 1024 * 1024;
const MAX_SIDE = 1600;
const QUALITIES = [0.7, 0.5, 0.3];

export type ReceiptSource = 'camera' | 'gallery';

/**
 * Lets the person take or choose a photo, and makes it small. Saving the image again removes the
 * hidden data of the original, such as the place where the photo was taken.
 * Returns null when the person cancels.
 */
export async function pickReceipt(source: ReceiptSource): Promise<ArrayBuffer | null> {
  const options = { mediaTypes: 'images', quality: 1, exif: false } as const;
  const result =
    source === 'camera'
      ? await ImagePicker.launchCameraAsync(options)
      : await ImagePicker.launchImageLibraryAsync(options);
  const asset = result.assets?.[0];
  if (!asset) return null;

  const context = ImageManipulator.manipulate(asset.uri);
  if (Math.max(asset.width, asset.height) > MAX_SIDE) {
    context.resize(asset.width > asset.height ? { width: MAX_SIDE } : { height: MAX_SIDE });
  }
  const image = await context.renderAsync();
  deleteQuietly(asset.uri);
  for (const compress of QUALITIES) {
    const { uri } = await image.saveAsync({ format: SaveFormat.JPEG, compress });
    const bytes = await new File(uri).arrayBuffer();
    deleteQuietly(uri);
    if (bytes.byteLength <= MAX_BYTES) return bytes;
  }
  throw new Error('The photo could not be made small enough');
}

/** Removes a temporary copy. A file that the app may not delete belongs to the gallery. */
function deleteQuietly(uri: string): void {
  try {
    new File(uri).delete();
  } catch {
    // The system clears this folder when it needs space.
  }
}
