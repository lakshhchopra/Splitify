import {
  expectSound,
  dinner,
  db,
  invite,
  makeGroup,
  makeToken,
  read,
  refused,
  signUp,
  today,
  type Person,
} from './server';
import type { Group, Member } from '@domain';

let groupId: string;
let asha: Person, ravi: Person, meera: Person;

beforeEach(async () => {
  const group = await makeGroup('Asha', 'Ravi', 'Meera');
  groupId = group.groupId;
  [asha, ravi, meera] = group.people as [Person, Person, Person];
});
afterEach(() => expectSound(groupId));

const group = () => read<Group>(`groups/${groupId}`);
const member = (person: Person) => read<Member>(`groups/${groupId}/members/${person.uid}`);
const settings = async () => {
  const { name, description, requireApproval, simplify, version } = await group();
  return { groupId, name, description, requireApproval, simplify, expectedVersion: version };
};

test('a person must finish the setup first, and gets one profile', async () => {
  const { Person: NewPerson } = await import('./server');
  const person = new NewPerson('New');
  await expect(person.send('createGroup', { name: 'X', description: '' })).rejects.toThrow(
    refused('ONBOARDING_REQUIRED'),
  );
  await person.send('completeOnboarding', { displayName: 'New', isAdult: true, consent: true });
  await person.send('updateProfile', { displayName: 'Newer' });
  await person.send('completeOnboarding', { displayName: 'Again', isAdult: true, consent: true });
  expect(await read(`users/${person.uid}`)).toMatchObject({ displayName: 'Newer' });
});

test('a new name reaches the groups and the debts', async () => {
  const { debtId } = await ravi.send('createDebt', {
    personId: asha.uid,
    iOwe: true,
    kind: 'loan',
    amount: 100,
    description: 'Cash',
    category: 'other',
    occurredOn: today,
  });
  await ravi.send('updateProfile', { displayName: 'Ravi Kumar' });
  expect((await member(ravi)).displayName).toBe('Ravi Kumar');
  expect(await read(`personalDebts/${debtId}`)).toMatchObject({
    names: { [ravi.uid]: 'Ravi Kumar' },
  });
});

test('settings change once per version, and only by managers', async () => {
  const next = { ...(await settings()), name: 'Flat 303' };
  await expect(ravi.send('updateGroup', next)).rejects.toThrow(refused('ROLE_INSUFFICIENT'));
  await asha.send('updateGroup', next);
  await expect(asha.send('updateGroup', next)).rejects.toThrow(refused('VERSION_CONFLICT'));
  expect(await read(`users/${ravi.uid}/groups/${groupId}`)).toMatchObject({ name: 'Flat 303' });
});

describe('invitations', () => {
  test('show the group before joining, and count each person once', async () => {
    const token = await invite(asha, groupId, 1);
    const kabir = await signUp('Kabir');
    expect(await kabir.ask('previewInvitation', { token })).toMatchObject({
      groupName: 'Flat 302',
      memberCount: 3,
      myStatus: null,
    });
    await kabir.send('redeemInvitation', { token });
    await kabir.send('redeemInvitation', { token });
    expect((await group()).memberCount).toBe(4);
    const late = await signUp('Late');
    await expect(late.send('redeemInvitation', { token })).rejects.toThrow(
      refused('INVITATION_INVALID'),
    );
    await expect(late.ask('previewInvitation', { token })).rejects.toThrow(
      refused('INVITATION_INVALID'),
    );
  });

  test('with one use let only one of two people in', async () => {
    const token = await invite(asha, groupId, 1);
    const people = await Promise.all([signUp('One'), signUp('Two')]);
    const results = await Promise.allSettled(
      people.map((person) => person.send('redeemInvitation', { token })),
    );
    expect(results.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
  });

  test('stop when revoked or unknown, and members cannot create them', async () => {
    await expect(invite(ravi, groupId)).rejects.toThrow(refused('ROLE_INSUFFICIENT'));
    const token = await invite(asha, groupId);
    const sent = await db.collection('invitations').where('groupId', '==', groupId).get();
    for (const row of sent.docs) await asha.send('revokeInvitation', { invitationId: row.id });
    const kabir = await signUp('Kabir');
    for (const bad of [token, makeToken()]) {
      await expect(kabir.send('redeemInvitation', { token: bad })).rejects.toThrow(
        refused('INVITATION_INVALID'),
      );
    }
  });

  test('by email reach only that address', async () => {
    const kabir = await signUp('Kabir');
    await asha.send('createInvitation', {
      kind: 'email',
      groupId,
      email: ` ${kabir.actor.email?.toUpperCase()}`.trim(),
      days: 7,
    });
    const { invitations } = await kabir.ask('listMyInvitations');
    expect(invitations).toMatchObject([{ groupName: 'Flat 302', invitedBy: 'Asha' }]);
    const { invitationId } = invitations[0];
    const other = await signUp('Other');
    expect(await other.ask('listMyInvitations')).toEqual({ invitations: [] });
    await expect(other.send('redeemInvitation', { invitationId })).rejects.toThrow(
      refused('INVITATION_INVALID'),
    );
    await kabir.send('redeemInvitation', { invitationId });
    expect((await member(kabir)).status).toBe('active');
  });

  test('can need approval', async () => {
    await asha.send('updateGroup', { ...(await settings()), requireApproval: true });
    const token = await invite(asha, groupId);
    const [kabir, zoya] = [await signUp('Kabir'), await signUp('Zoya')];
    for (const person of [kabir, zoya]) await person.send('redeemInvitation', { token });
    await expect(kabir.send('createExpense', dinner(groupId, kabir, 100, kabir))).rejects.toThrow(
      refused('NOT_MEMBER'),
    );
    await asha.send('decideJoin', { groupId, personId: kabir.uid, accept: true });
    await asha.send('decideJoin', { groupId, personId: zoya.uid, accept: false });
    expect((await member(kabir)).status).toBe('active');
    expect((await member(zoya)).status).toBe('removed');
    expect((await group()).memberCount).toBe(4);
  });
});

test('ownership moves to one person, and the old owner becomes an admin', async () => {
  const transfer = (to: Person, groupName = 'Flat 302') =>
    asha.send('transferOwnership', { groupId, personId: to.uid, groupName });
  await expect(transfer(ravi, 'Flat')).rejects.toThrow(refused('VALIDATION'));
  const results = await Promise.allSettled([transfer(ravi), transfer(meera)]);
  expect(results.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
  expect((await member(asha)).role).toBe('admin');
});

test('leaving needs a balance of zero', async () => {
  await asha.send('createExpense', dinner(groupId, asha, 1000, asha, ravi));
  await expect(ravi.send('leaveGroup', { groupId })).rejects.toThrow(refused('BALANCE_NOT_ZERO'));
  await expect(asha.send('leaveGroup', { groupId })).rejects.toThrow(
    refused('OWNER_MUST_TRANSFER'),
  );
  await meera.send('leaveGroup', { groupId });
  expect((await member(meera)).status).toBe('left');
});

test('a removed person keeps a statement, loses access, and can still be settled', async () => {
  await asha.send('createExpense', dinner(groupId, asha, 1000, asha, ravi));
  const removal = { groupId, personId: ravi.uid, reason: 'Moved out' };
  await expect(meera.send('removeMember', removal)).rejects.toThrow(refused('ROLE_INSUFFICIENT'));
  const [, write] = await Promise.allSettled([
    asha.send('removeMember', removal),
    ravi.send('createExpense', dinner(groupId, ravi, 10, ravi)),
  ]);
  if (write?.status === 'rejected') {
    expect(write.reason).toEqual(refused('NOT_MEMBER'));
  }
  const statements = await db.collection('finalStatements').where('personId', '==', ravi.uid).get();
  expect(statements.docs.map((row) => row.data())).toMatchObject([
    { groupName: 'Flat 302', lines: [{ name: 'Asha', amount: 500 }] },
  ]);
  await expect(ravi.send('createExpense', dinner(groupId, ravi, 100, ravi))).rejects.toThrow(
    refused('NOT_MEMBER'),
  );
  await asha.send('recordSettlement', {
    groupId,
    payerId: ravi.uid,
    payeeId: asha.uid,
    amount: 500,
    method: 'cash',
    reference: '',
    note: '',
    occurredOn: today,
  });
  // A new expense cannot include someone who left.
  await expect(asha.send('createExpense', dinner(groupId, asha, 1000, asha, ravi))).rejects.toThrow(
    refused('VALIDATION'),
  );
});

test('an archived group is read only until the owner opens it again', async () => {
  const archive = (archived: boolean) => asha.send('setGroupArchived', { groupId, archived });
  await expect(ravi.send('setGroupArchived', { groupId, archived: true })).rejects.toThrow(
    refused('ROLE_INSUFFICIENT'),
  );
  await archive(true);
  await expect(ravi.send('createExpense', dinner(groupId, ravi, 100, ravi))).rejects.toThrow(
    refused('GROUP_ARCHIVED'),
  );
  await archive(false);
  await ravi.send('createExpense', dinner(groupId, ravi, 100, ravi));
});

describe('deleting an account', () => {
  test('removes the person, and keeps what the others need', async () => {
    const { getAuth } = await import('firebase-admin/auth');
    await getAuth().createUser({ uid: meera.uid, email: meera.actor.email ?? '' });
    await meera.send('createExpense', dinner(groupId, meera, 300, meera));
    await meera.send('deleteAccount', {});
    expect(await member(meera)).toMatchObject({ displayName: 'Former member', status: 'left' });
    expect(await read(`users/${meera.uid}`)).toMatchObject({ email: '', status: 'deleted' });
    expect((await group()).memberCount).toBe(2);
    await expect(getAuth().getUser(meera.uid)).rejects.toThrow();
    await expect(meera.send('updateProfile', { displayName: 'Back' })).rejects.toThrow(
      refused('ONBOARDING_REQUIRED'),
    );
  });

  test('needs a recent sign-in, no debts and no group that depends on it', async () => {
    await asha.send('createExpense', dinner(groupId, asha, 1000, asha, ravi));
    await expect(asha.send('deleteAccount', {})).rejects.toThrow(/Settle up.*owner/);
    (meera.actor as { authTime: number }).authTime = Date.now() - 600_000;
    await expect(meera.send('deleteAccount', {})).rejects.toThrow(refused('REAUTH_REQUIRED'));
    expect((await member(meera)).status).toBe('active');
  });
});
