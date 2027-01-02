import sharp from 'sharp';

import type { Attachment } from '@domain';

import { failStaleUploads } from '../../functions/src/jobs';
import { processUpload, type Files } from '../../functions/src/receipts';
import { db, dinner, makeGroup, read, refused, type Person } from './server';

let groupId: string, recordId: string;
let asha: Person, ravi: Person;
const stored = new Map<string, Buffer>();
const files: Files = {
  read: async (path) => stored.get(path) as Buffer,
  write: async (path, bytes) => void stored.set(path, bytes),
  remove: async (path) => void stored.delete(path),
};

beforeEach(async () => {
  const group = await makeGroup('Asha', 'Ravi');
  groupId = group.groupId;
  [asha, ravi] = group.people as [Person, Person];
  ({ recordId } = await asha.send('createExpense', dinner(groupId, asha, 100, asha, ravi)));
});

const start = () => asha.send('createAttachment', { groupId, recordId, sizeBytes: 1000 });
const attachment = (id: string) => read<Attachment>(`groups/${groupId}/attachments/${id}`);

test('a photo is cleaned of its location and published', async () => {
  const { attachmentId, path } = await start();
  const photo = await sharp({
    create: { width: 3000, height: 100, channels: 3, background: 'red' },
  })
    .withExif({ IFD3: { GPSLatitude: '19/1 4/1 0/1', GPSLatitudeRef: 'N' } })
    .jpeg()
    .toBuffer();
  expect((await sharp(photo).metadata()).exif).toBeDefined();
  stored.set(path, photo);
  await processUpload(db, files, path);
  await processUpload(db, files, path);
  const result = stored.get(`receipts/${groupId}/${attachmentId}`) as Buffer;
  expect(await sharp(result).metadata()).toMatchObject({ format: 'jpeg', width: 2048 });
  expect((await sharp(result).metadata()).exif).toBeUndefined();
  expect(stored.has(path)).toBe(false);
  expect((await attachment(attachmentId)).status).toBe('uploaded');
});

test('a file that only pretends to be a photo is refused', async () => {
  const { attachmentId, path } = await start();
  stored.set(path, Buffer.from('<script>alert(1)</script>'));
  await processUpload(db, files, path);
  expect((await attachment(attachmentId)).status).toBe('failed');
  expect(stored.has(path)).toBe(false);
});

test('limits, deletion and uploads that never arrive', async () => {
  const ids: string[] = [];
  for (let i = 0; i < 5; i += 1) ids.push((await start()).attachmentId);
  await expect(start()).rejects.toThrow(refused('QUOTA_EXCEEDED'));
  const deletion = { groupId, attachmentId: ids[0] as string, reason: 'Wrong photo' };
  await expect(ravi.send('deleteAttachment', deletion)).rejects.toThrow(
    refused('ROLE_INSUFFICIENT'),
  );
  await failStaleUploads(db, Date.now() + 2 * 86_400_000);
  expect((await attachment(ids[1] as string)).status).toBe('failed');
});
