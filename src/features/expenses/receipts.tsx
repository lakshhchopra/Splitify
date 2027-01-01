import { Image } from 'expo-image';
import { useState } from 'react';
import { StyleSheet } from 'react-native';

import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { Section } from '@/components/layout';
import { Failure } from '@/components/state-views';
import type { Attachment } from '@/domain/records';
import { personName } from '@/domain/views';
import { confirm } from '@/features/confirm';
import { useData } from '@/features/data/data-context';
import { useCommand } from '@/features/data/use-command';
import { useGroup } from '@/features/groups/use-group';
import { radius } from '@/theme/tokens';

import { pickReceipt, type ReceiptSource } from './receipt-file';

const MIME = 'image/jpeg';
const MAX_RECEIPTS = 5;

export function Receipts({
  rootId,
  groupId,
}: {
  readonly rootId: string;
  readonly groupId: string;
}) {
  const { engine, remote, snapshot } = useData();
  const context = useGroup(groupId);
  const { busy, failure, setFailure, perform } = useCommand();
  const receipts = snapshot.attachments.filter(
    (a) => a.expense_root_id === rootId && a.status === 'uploaded',
  );

  const add = async (source: ReceiptSource) => {
    let file: ArrayBuffer | null;
    try {
      file = await pickReceipt(source);
    } catch {
      return setFailure('The photo could not be used. Allow the camera, or choose another photo.');
    }
    if (file === null) return;
    const bytes = file;
    await perform(async () => {
      const request = { expense_root_id: rootId, mime: MIME, size: bytes.byteLength };
      const path = String((await engine.run('add_receipt', request)).path);
      const attachment = { attachment_id: path.slice(path.lastIndexOf('/') + 1) };
      try {
        await remote.uploadReceipt(path, bytes, MIME);
        await engine.run('confirm_receipt', attachment);
      } catch (error) {
        // Gives the reserved space back.
        await engine.run('delete_receipt', attachment).catch(() => undefined);
        await remote.removeReceipt(path).catch(() => undefined);
        throw error;
      }
    });
  };

  if (context === null) return null;
  return (
    <Section title="Receipts">
      {receipts.length === 0 && <AppText color="textMuted">No receipts.</AppText>}
      {receipts.map((receipt) => (
        <Receipt key={receipt.id} receipt={receipt} />
      ))}
      <Failure message={failure} />
      {context.can('A3') && receipts.length < MAX_RECEIPTS && (
        <>
          <Button
            icon="camera-outline"
            label="Take a photo"
            variant="secondary"
            busy={busy}
            onPress={() => void add('camera')}
          />
          <Button
            icon="image-outline"
            label="Choose a photo"
            variant="secondary"
            busy={busy}
            onPress={() => void add('gallery')}
          />
        </>
      )}
    </Section>
  );
}

function Receipt({ receipt }: { readonly receipt: Attachment }) {
  const { remote, engine, snapshot } = useData();
  const context = useGroup(receipt.group_id);
  const { busy, failure, perform } = useCommand();
  const [url, setUrl] = useState<string | null>(null);
  const path = `${receipt.group_id}/${receipt.id}`;
  const uploader = snapshot.members.find(
    (m) => m.group_id === receipt.group_id && m.person_id === receipt.uploaded_by,
  );
  const mine = receipt.uploaded_by === snapshot.me;
  const canDelete = mine
    ? context?.can('A10')
    : context?.can('A11', uploader?.status !== 'active' || uploader.role === 'member');

  const remove = async () => {
    if (!(await confirm('Delete this receipt?', 'This cannot be undone.', 'Delete'))) return;
    await perform(async () => {
      await engine.run('delete_receipt', { attachment_id: receipt.id });
      await remote.removeReceipt(path);
    });
  };

  return (
    <>
      <AppText>{`Added by ${personName(snapshot, receipt.uploaded_by)}`}</AppText>
      {url === null ? (
        <Button
          icon="eye-outline"
          label="Show receipt"
          variant="secondary"
          busy={busy}
          onPress={() => void perform(async () => setUrl(await remote.receiptUrl(path)))}
        />
      ) : (
        <Image
          accessibilityLabel="Receipt photo"
          source={{ uri: url }}
          // Never written to the phone without encryption.
          cachePolicy="memory"
          contentFit="contain"
          style={styles.image}
        />
      )}
      <Failure message={failure} />
      {canDelete && (
        <Button
          icon="delete-outline"
          label="Delete receipt"
          variant="secondary"
          busy={busy}
          onPress={() => void remove()}
        />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  image: { width: '100%', aspectRatio: 3 / 4, borderRadius: radius.md },
});
