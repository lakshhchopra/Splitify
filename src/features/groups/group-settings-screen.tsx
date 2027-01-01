import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Share } from 'react-native';

import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { Chips, TextField, Toggle } from '@/components/form';
import { Row, Section } from '@/components/layout';
import { ReasonButton } from '@/components/reason-button';
import { Failure } from '@/components/state-views';
import { toIsoDate, formatDate } from '@/domain/dates';
import type { Group, Member } from '@/domain/records';
import { fullName, personName } from '@/domain/views';
import { useSession } from '@/features/auth/session-context';
import { confirm } from '@/features/confirm';
import { DataScreen } from '@/features/data/data-screen';
import { MissingScreen } from '@/features/data/missing-screen';
import { useCommand } from '@/features/data/use-command';

import { useGroup } from './use-group';

const ROLES = { owner: 'Owner', admin: 'Admin', member: 'Member' } as const;

export function GroupSettingsScreen() {
  const context = useGroup();
  if (context === null) return <MissingScreen />;
  const { group, snapshot, can } = context;
  const members = snapshot.members.filter((m) => m.group_id === group.id);
  const requests = members.filter((m) => m.status === 'pending_approval');

  return (
    <DataScreen title={group.name}>
      {group.description !== '' && <AppText color="textMuted">{group.description}</AppText>}
      {can('A15') &&
        requests.map((member) => <JoinRequest key={member.person_id} member={member} />)}
      <Members members={members.filter((m) => m.status === 'active')} />
      {can('A14') && <Invitations groupId={group.id} />}
      {can('A12') && <Details key={group.version} group={group} />}
      <Leave />
    </DataScreen>
  );
}

function JoinRequest({ member }: { readonly member: Member }) {
  const { snapshot } = useGroup(member.group_id) ?? {};
  const { busy, failure, run } = useCommand();
  const decide = (approve: boolean) =>
    void run('decide_join', { group_id: member.group_id, person_id: member.person_id, approve });
  if (!snapshot) return null;
  return (
    <Section title={`${personName(snapshot, member.person_id)} wants to join`}>
      <Failure message={failure} />
      <Button icon="check" label="Let them in" busy={busy} onPress={() => decide(true)} />
      <Button label="Decline" variant="secondary" busy={busy} onPress={() => decide(false)} />
    </Section>
  );
}

function Members({ members }: { readonly members: readonly Member[] }) {
  const context = useGroup();
  const [selected, setSelected] = useState<string | null>(null);
  if (context === null) return null;
  const { snapshot, me, can } = context;
  const name = (id: string) => personName(snapshot, id);
  const sorted = [...members].sort((a, b) => name(a.person_id).localeCompare(name(b.person_id)));
  const manageable = sorted.filter(
    (m) => m.person_id !== me && can(m.role === 'member' ? 'A16' : 'A17') && m.role !== 'owner',
  );
  const member = manageable.find((m) => m.person_id === selected);

  return (
    <>
      <Section title="Members">
        {sorted.map((m) => (
          <Row
            key={m.person_id}
            person={{ id: m.person_id, name: fullName(snapshot, m.person_id) }}
            title={name(m.person_id)}
            value={ROLES[m.role]}
          />
        ))}
      </Section>
      {manageable.length > 0 && (
        <Chips
          label="Manage a member"
          options={manageable.map((m) => ({
            value: m.person_id,
            label: name(m.person_id),
            personId: m.person_id,
          }))}
          selected={selected === null ? [] : [selected]}
          onPress={(id) => setSelected(id === selected ? null : id)}
        />
      )}
      {member !== undefined && (
        <ManageMember key={`${member.person_id}/${member.version}`} member={member} />
      )}
    </>
  );
}

function ManageMember({ member }: { readonly member: Member }) {
  const context = useGroup();
  const { controller } = useSession();
  const { busy, failure, run, perform } = useCommand();
  const [groupName, setGroupName] = useState<string | null>(null);
  if (context === null) return null;
  const { group, snapshot, can } = context;
  const name = personName(snapshot, member.person_id);
  const target = {
    group_id: member.group_id,
    person_id: member.person_id,
    expected_version: member.version,
  };
  const newRole = member.role === 'admin' ? 'member' : 'admin';

  const transfer = async () => {
    const confirmed = await perform(async () => {
      await controller.confirmIdentity();
      return true;
    });
    if (confirmed) await run('transfer_ownership', { ...target, confirmation: groupName ?? '' });
  };

  return (
    <Section title={name}>
      <Failure message={failure} />
      {can('A18') && (
        <Button
          label={newRole === 'admin' ? `Make ${name} an admin` : `Make ${name} a normal member`}
          variant="secondary"
          busy={busy}
          onPress={() => void run('change_role', { ...target, role: newRole })}
        />
      )}
      {can('A20') &&
        (groupName === null ? (
          <Button
            label={`Make ${name} the owner`}
            variant="secondary"
            onPress={() => setGroupName('')}
          />
        ) : (
          <>
            <TextField
              label={`Type "${group.name}" to hand over the group`}
              hint="You become an admin. You must confirm with Google."
              value={groupName}
              onChangeText={setGroupName}
            />
            <Button
              label="Confirm with Google and hand over"
              variant="danger"
              busy={busy}
              onPress={() => void transfer()}
            />
          </>
        ))}
      <ReasonButton
        icon="account-remove-outline"
        label={`Remove ${name}`}
        busy={busy}
        onConfirm={(reason) => void run('remove_member', { ...target, reason })}
      />
      <AppText variant="caption" color="textMuted">
        Removing someone keeps their expenses and what they owe or are owed.
      </AppText>
    </Section>
  );
}

const WAYS = [
  { value: 'code', label: 'With a code', icon: 'ticket-confirmation-outline' },
  { value: 'email', label: 'By Google email', icon: 'email-outline' },
] as const;

function Invitations({ groupId }: { readonly groupId: string }) {
  const { snapshot, group } = useGroup(groupId) ?? {};
  const { busy, failure, setFailure, run } = useCommand();
  const [way, setWay] = useState<'code' | 'email'>('code');
  const [email, setEmail] = useState('');
  const [result, setResult] = useState<{ code: string | null } | null>(null);
  if (!snapshot || !group) return null;
  const open = snapshot.sent_invitations.filter((i) => i.group_id === groupId);

  const create = async () => {
    setResult(null);
    if (way === 'email' && !/^\S+@\S+\.\S+$/.test(email.trim())) {
      return setFailure('Enter a valid email address.');
    }
    const payload = way === 'email' ? { email: email.trim() } : {};
    const created = await run('create_invitation', { group_id: groupId, ...payload });
    if (created === null) return;
    setEmail('');
    setResult({ code: typeof created.code === 'string' ? created.code : null });
  };
  const code = result?.code?.replace(/(.{4})(?=.)/g, '$1-');

  return (
    <Section title="Invite people">
      <Chips label="How" options={WAYS} selected={[way]} onPress={setWay} />
      {way === 'email' && (
        <TextField
          label="Their Google email address"
          hint="They see the invitation in the app. No email is sent."
          value={email}
          onChangeText={setEmail}
          keyboardType="email-address"
          autoCapitalize="none"
        />
      )}
      <Failure message={failure} />
      <Button
        label={way === 'code' ? 'Create a code' : 'Invite'}
        busy={busy}
        onPress={() => void create()}
      />
      {result !== null && code === undefined && (
        <AppText>Invited. They can join from the Home screen of the app.</AppText>
      )}
      {code !== undefined && (
        <>
          <AppText variant="heading" selectable>
            {code}
          </AppText>
          <AppText variant="caption" color="textMuted">
            Works for 5 people and 7 days. Share it now: it is not shown again.
          </AppText>
          <Button
            icon="share-variant-outline"
            label="Share code"
            variant="secondary"
            onPress={() =>
              void Share.share({
                message: `Join "${group.name}" in Splitify. Open the app, choose "Join a group" and enter this code: ${code}`,
              })
            }
          />
        </>
      )}
      {open.map((invitation) => (
        <OpenInvitation key={invitation.id} {...invitation} />
      ))}
    </Section>
  );
}

interface OpenInvitationProps {
  readonly id: string;
  readonly expires_at: string;
  readonly max_uses: number;
  readonly uses: number;
}

function OpenInvitation({ id, expires_at: expires, max_uses: max, uses }: OpenInvitationProps) {
  const { busy, failure, run } = useCommand();
  return (
    <>
      <Row
        icon={max === 1 ? 'email-outline' : 'ticket-confirmation-outline'}
        tone="neutral"
        title={max === 1 ? 'Email invitation' : `Code, used ${uses} of ${max} times`}
        subtitle={`Ends on ${formatDate(toIsoDate(Date.parse(expires)))}`}
      />
      <Failure message={failure} />
      <Button
        label="Cancel this invitation"
        variant="secondary"
        busy={busy}
        onPress={() => void run('revoke_invitation', { invitation_id: id })}
      />
    </>
  );
}

function Details({ group }: { readonly group: Group }) {
  const { busy, failure, setFailure, run } = useCommand();
  const [name, setName] = useState(group.name);
  const [description, setDescription] = useState(group.description);
  const [approval, setApproval] = useState(group.require_approval);

  const save = () => {
    if (name.trim() === '') return setFailure('Enter a name for the group.');
    void run('update_group', {
      group_id: group.id,
      name: name.trim(),
      description: description.trim(),
      require_approval: approval,
      expected_version: group.version,
    });
  };

  return (
    <Section title="Group details">
      <TextField label="Name" value={name} onChangeText={setName} maxLength={80} />
      <TextField
        label="Description"
        value={description}
        onChangeText={setDescription}
        maxLength={500}
        multiline
      />
      <Toggle label="New people need approval" value={approval} onChange={setApproval} />
      <Failure message={failure} />
      <Button label="Save" busy={busy} onPress={save} />
    </Section>
  );
}

function Leave() {
  const router = useRouter();
  const context = useGroup();
  const { busy, failure, run } = useCommand();
  if (context === null) return null;
  const { group, can } = context;
  const archived = group.status === 'archived';

  const leave = async () => {
    const sure = await confirm(
      'Leave this group?',
      'You will no longer see its expenses. You keep a final statement.',
      'Leave',
    );
    if (sure && (await run('leave_group', { group_id: group.id })) !== null) {
      router.dismissTo('/groups');
    }
  };
  const archive = async () => {
    const sure =
      archived ||
      (await confirm(
        'Archive this group?',
        'Everyone can still read it, but nobody can change it. You can undo this.',
        'Archive',
      ));
    if (sure) await run('set_group_archived', { group_id: group.id, archived: !archived });
  };

  return (
    <>
      <Failure message={failure} />
      {can('A13') ? (
        <Button
          icon="archive-outline"
          label={archived ? 'Open the group again' : 'Archive group'}
          variant="secondary"
          busy={busy}
          onPress={() => void archive()}
        />
      ) : (
        <Button
          label="Leave group"
          icon="exit-to-app"
          variant="secondary"
          busy={busy}
          onPress={() => void leave()}
        />
      )}
    </>
  );
}
