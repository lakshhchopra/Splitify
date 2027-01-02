import type { Firestore } from 'firebase-admin/firestore';
import sharp from 'sharp';

import type { Attachment } from '@domain';

import { inGroup } from './context';

const MAX_PIXELS = 50_000_000;

/** Reads the real image and writes it again. This drops the location and everything else hidden. */
export async function cleanImage(bytes: Buffer): Promise<Buffer> {
  return sharp(bytes, { limitInputPixels: MAX_PIXELS })
    .rotate()
    .resize({ width: 2048, height: 2048, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 80, mozjpeg: true })
    .toBuffer();
}

export interface Files {
  read(path: string): Promise<Buffer>;
  write(path: string, bytes: Buffer): Promise<void>;
  remove(path: string): Promise<void>;
}

/** Turns an upload into a receipt that the group can see. Safe to run twice. */
export async function processUpload(db: Firestore, files: Files, path: string): Promise<void> {
  const [folder, uid, groupId, attachmentId] = path.split('/');
  if (folder !== 'uploads' || !uid || !groupId || !attachmentId) return;
  const reference = inGroup<Attachment>(db, groupId, 'attachments').doc(attachmentId);
  const attachment = (await reference.get()).data();
  if (attachment?.status === 'pending' && attachment.uploadedBy === uid) {
    try {
      const image = await cleanImage(await files.read(path));
      await files.write(`receipts/${groupId}/${attachmentId}`, image);
      await reference.update({ status: 'uploaded', sizeBytes: image.length });
    } catch {
      await reference.update({ status: 'failed', failure: 'This file is not a usable photo.' });
    }
  }
  await files.remove(path);
}
