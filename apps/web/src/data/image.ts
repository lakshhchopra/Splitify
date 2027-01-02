import type { FirebaseStorage } from 'firebase/storage';

import { app, emulated } from './firebase';

let storage: Promise<{ files: FirebaseStorage; sdk: typeof import('firebase/storage') }> | null =
  null;

/** Loaded with the first receipt. Most visits never need it. */
const open = () =>
  (storage ??= import('firebase/storage').then((sdk) => {
    const files = sdk.getStorage(app);
    if (emulated) sdk.connectStorageEmulator(files, '127.0.0.1', 9199);
    return { files, sdk };
  }));

const MAX_SIDE = 2048;

/** Makes a photo small enough for a slow connection. The server cleans it again. */
export async function shrinkPhoto(file: Blob): Promise<Blob> {
  const image = await createImageBitmap(file).catch(() => null);
  if (image === null) throw new Error('This file is not a photo that the browser can open.');
  const scale = Math.min(1, MAX_SIDE / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.8));
  if (blob === null) throw new Error('This photo could not be prepared.');
  return blob;
}

export async function uploadPhoto(path: string, photo: Blob): Promise<void> {
  const { files, sdk } = await open();
  await sdk.uploadBytes(sdk.ref(files, path), photo, { contentType: 'image/jpeg' });
}

const photos = new Map<string, Promise<string>>();

/** The address of a receipt inside this tab. Every download checks that I am still a member. */
export function loadReceipt(groupId: string, attachmentId: string): Promise<string> {
  const path = `receipts/${groupId}/${attachmentId}`;
  const known = photos.get(path);
  if (known) return known;
  const loading = open()
    .then(({ files, sdk }) => sdk.getBlob(sdk.ref(files, path)))
    .then((blob) => URL.createObjectURL(blob));
  loading.catch(() => photos.delete(path));
  photos.set(path, loading);
  return loading;
}
