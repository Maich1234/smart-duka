import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { Platform } from 'react-native';

const MAX_LOGO_BYTES = 256 * 1024;

function removeTemporaryLogo(uri: string): void {
  try {
    if (Platform.OS === 'web') {
      if (uri.startsWith('blob:')) URL.revokeObjectURL(uri);
    } else {
      const file = new File(uri);
      if (file.exists) file.delete();
    }
  } catch {
    // Cache cleanup should not change the outcome of an upload.
  }
}

export async function prepareShopLogo(asset: { uri: string; width: number; height: number; fileSize?: number }) {
  if (!asset.width || !asset.height) throw new Error('Could not read that image. Choose another logo.');
  if ((asset.fileSize ?? 0) > 25 * 1024 * 1024 || asset.width * asset.height > 64_000_000) {
    throw new Error('Choose a smaller image for your shop logo.');
  }
  const landscape = asset.width >= asset.height;
  const originalEdge = Math.max(asset.width, asset.height);

  for (const size of new Set([384, 256, 192].map((edge) => Math.min(originalEdge, edge)))) {
    const context = ImageManipulator.manipulate(asset.uri);
    const rendered = await context.resize(landscape ? { width: size } : { height: size }).renderAsync();
    const image = await rendered.saveAsync({ format: SaveFormat.PNG, base64: true });
    let keep = false;
    try {
      const blob = Platform.OS === 'web' ? await (await fetch(image.uri)).blob() : undefined;
      const sizeBytes = blob?.size ?? new File(image.uri).size;
      if (sizeBytes > 0 && sizeBytes <= MAX_LOGO_BYTES) {
        keep = true;
        return {
          uri: image.uri,
          blob,
          base64: image.base64,
          cleanup: () => removeTemporaryLogo(image.uri),
        };
      }
    } finally {
      if (!keep) removeTemporaryLogo(image.uri);
    }
  }
  throw new Error('Could not make this logo small enough. Choose a simpler image.');
}
