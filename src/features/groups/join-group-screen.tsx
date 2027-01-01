import { useRouter } from 'expo-router';
import { useState } from 'react';

import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { TextField } from '@/components/form';
import { EmptyState, Section } from '@/components/layout';
import { Failure } from '@/components/state-views';
import type { InvitationPreview, Payload } from '@/data/remote/remote-api';
import { useData } from '@/features/data/data-context';
import { DataScreen } from '@/features/data/data-screen';
import { useCommand } from '@/features/data/use-command';

const CODE_LENGTH = 12;
const INVALID = 'This code does not work. It may have expired or been used up. Ask for a new one.';

export function JoinGroupScreen() {
  const router = useRouter();
  const { snapshot, remote } = useData();
  const { busy, failure, setFailure, perform, run } = useCommand();
  const [code, setCode] = useState('');
  const [preview, setPreview] = useState<InvitationPreview | null>(null);
  const [waiting, setWaiting] = useState(false);
  const invited = snapshot.invitations.filter((i) => i.status === 'invited');

  const check = async () => {
    if (code.replace(/[^0-9a-z]/gi, '').length !== CODE_LENGTH) {
      return setFailure(`A code has ${CODE_LENGTH} letters and numbers.`);
    }
    const found = await perform(async () => ({ preview: await remote.previewInvitation(code) }));
    if (found === null) return;
    setPreview(found.preview);
    if (found.preview === null) setFailure(INVALID);
  };

  const join = async (payload: Payload) => {
    const result = await run('redeem_invitation', payload);
    if (result === null) return;
    if (result.status === 'active') router.replace(`/group/${String(result.group_id)}`);
    else if (result.status === 'pending_approval') setWaiting(true);
    else setFailure(INVALID);
  };

  if (waiting) {
    return (
      <DataScreen title="Request sent">
        <EmptyState
          icon="clock-outline"
          title="Waiting for approval"
          message="You can open the group when an admin of the group lets you in."
        />
      </DataScreen>
    );
  }
  return (
    <DataScreen title="Join a group">
      <EmptyState
        icon="ticket-confirmation-outline"
        title="Have an invitation?"
        message="Ask a member of the group for a code with 12 letters and numbers."
      />
      {invited.map(({ id, group_name: name }) => (
        <Section key={id} title={`You are invited to ${name}`}>
          <Button
            label={`Join ${name}`}
            busy={busy}
            onPress={() => void join({ invitation_id: id })}
          />
        </Section>
      ))}
      <TextField
        icon="ticket-confirmation-outline"
        label="Invitation code"
        value={code}
        onChangeText={(text) => {
          setCode(text);
          setPreview(null);
        }}
        autoCapitalize="characters"
        autoCorrect={false}
        maxLength={20}
      />
      <Failure message={failure} />
      {preview === null ? (
        <Button label="Check code" busy={busy} onPress={() => void check()} />
      ) : (
        <>
          <AppText>
            {`${preview.group_name}, ${preview.members} ${preview.members === 1 ? 'member' : 'members'}. The members will see your name.`}
          </AppText>
          <Button
            label={`Join ${preview.group_name}`}
            busy={busy}
            onPress={() => void join({ code })}
          />
        </>
      )}
    </DataScreen>
  );
}
