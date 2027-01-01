import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

const folder = () => new Directory(Paths.cache, 'export');

/** Exports are not encrypted, so they are removed when the app starts and when a person leaves. */
export function clearExports(): void {
  try {
    if (folder().exists) folder().delete();
  } catch {
    // The next start tries again.
  }
}

export async function shareFile(name: string, content: string, mimeType: string): Promise<void> {
  clearExports();
  folder().create({ intermediates: true });
  const file = new File(folder(), name);
  file.create();
  await file.write(content);
  await Sharing.shareAsync(file.uri, { mimeType, dialogTitle: name });
}
