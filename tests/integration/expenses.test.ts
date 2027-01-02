import { randomUUID } from 'node:crypto';

import { addDays, addYears } from '@domain';

import {
  db,
  dinner,
  expectSound,
  makeGroup,
  owes,
  record,
  refused,
  signUp,
  today,
  type Person,
} from './server';

let groupId: string;
let asha: Person, ravi: Person, meera: Person;

beforeEach(async () => {
  const group = await makeGroup('Asha', 'Ravi', 'Meera');
  groupId = group.groupId;
  [asha, ravi, meera] = group.people as [Person, Person, Person];
});
afterEach(() => expectSound(groupId));

const create = async (who: Person, total: number, ...people: Person[]) =>
  (await who.send('createExpense', dinner(groupId, who, total, ...people))).recordId as string;

test('only the people who were there pay', async () => {
  await create(asha, 60_001, asha, ravi);
  expect(await owes(groupId, ravi, asha)).toBe(30_000 + (ravi.uid < asha.uid ? 1 : 0));
  expect(await owes(groupId, meera, asha)).toBe(0);
});

test('bills with an old date are accepted, and future ones are refused', async () => {
  const on = (occurredOn: string) =>
    ravi.send('createExpense', { ...dinner(groupId, ravi, 900, asha, ravi, meera), occurredOn });
  const { recordId } = await on(addYears(today, -3));
  expect((await record(groupId, recordId)).occurredOn).toBe(addYears(today, -3));
  await expect(on(addDays(today, 5))).rejects.toThrow(refused('VALIDATION'));
});

test.each([
  ['exact', { a: 100, b: 700, c: 200 }, [100, 700, 200]],
  ['percentage', { a: 5000, b: 2500, c: 2500 }, [500, 250, 250]],
  ['shares', { a: 1, b: 1, c: 3 }, [200, 200, 600]],
  ['custom', { a: 100, b: 0, c: 0 }, [400, 300, 300]],
] as const)('splits by %s', async (splitMethod, values, expected) => {
  const { recordId } = await asha.send('createExpense', {
    ...dinner(groupId, asha, 1000),
    splitMethod,
    splitInput: { [asha.uid]: values.a, [ravi.uid]: values.b, [meera.uid]: values.c },
  });
  const { shares } = await record(groupId, recordId);
  expect([asha, ravi, meera].map(({ uid }) => shares[uid])).toEqual(expected);
});

test('several people can pay, also someone who took no part', async () => {
  await asha.send('createExpense', {
    ...dinner(groupId, asha, 90_000, ravi),
    paid: { [asha.uid]: 50_000, [meera.uid]: 40_000 },
  });
  expect(await owes(groupId, ravi, asha)).toBe(50_000);
  expect(await owes(groupId, ravi, meera)).toBe(40_000);
});

test('a wrong sum or a stranger is refused, and nothing is written', async () => {
  const stranger = await signUp('Stranger');
  const good = dinner(groupId, asha, 1000, asha, ravi);
  await expect(asha.send('createExpense', { ...good, paid: { [asha.uid]: 999 } })).rejects.toThrow(
    refused('VALIDATION'),
  );
  await expect(
    asha.send('createExpense', dinner(groupId, asha, 1000, asha, stranger)),
  ).rejects.toThrow(refused('VALIDATION'));
  await expect(stranger.send('createExpense', good)).rejects.toThrow(refused('NOT_MEMBER'));
  expect((await db.collection(`groups/${groupId}/records`).get()).size).toBe(0);
});

test('sending the same request twice creates one expense', async () => {
  const opId = randomUUID();
  const payload = dinner(groupId, asha, 1000, asha, ravi);
  const results = await Promise.all([
    asha.send('createExpense', payload, opId),
    asha.send('createExpense', payload, opId),
  ]);
  expect(results[0]).toEqual(results[1]);
  expect(await owes(groupId, ravi, asha)).toBe(500);
  await expect(
    asha.send('createExpense', { ...payload, total: 2000, paid: { [asha.uid]: 2000 } }, opId),
  ).rejects.toThrow(refused('IDEMPOTENCY_CONFLICT'));
});

test('an edit replaces the amounts and keeps the history', async () => {
  const recordId = await create(ravi, 1000, asha, ravi);
  const change = {
    ...dinner(groupId, ravi, 1200, asha, ravi, meera),
    recordId,
    expectedHeadId: recordId,
    reason: 'Meera came too',
  };
  await ravi.send('reviseExpense', change);
  expect(await owes(groupId, asha, ravi)).toBe(400);
  expect(await owes(groupId, meera, ravi)).toBe(400);
  // The second device still shows the first version.
  await expect(ravi.send('reviseExpense', change)).rejects.toThrow(refused('VERSION_CONFLICT'));
  const entries = await db.collection(`groups/${groupId}/entries`).get();
  expect(entries.docs.map((row) => row.data().kind).sort()).toEqual([
    'expense',
    'reversal',
    'revision',
  ]);
});

test('two edits at the same time: one wins', async () => {
  const recordId = await create(asha, 1000, asha, ravi);
  const edit = (total: number) =>
    asha.send('reviseExpense', {
      ...dinner(groupId, asha, total, asha, ravi),
      recordId,
      expectedHeadId: recordId,
      reason: 'Wrong amount',
    });
  const results = await Promise.allSettled([edit(2000), edit(4000)]);
  expect(results.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
});

test('a deleted expense stops counting, and cannot be deleted again', async () => {
  const recordId = await create(ravi, 1000, asha, ravi);
  const payload = { groupId, recordId, expectedHeadId: recordId, reason: 'Entered twice' };
  await ravi.send('deleteExpense', payload);
  expect(await owes(groupId, asha, ravi)).toBe(0);
  expect((await record(groupId, recordId)).status).toBe('deleted');
  await expect(ravi.send('deleteExpense', payload)).rejects.toThrow(refused('REVERSAL_IS_FINAL'));
});

test('members change only their own expenses, and the owner all of them', async () => {
  const recordId = await create(ravi, 1000, asha, ravi);
  const payload = { groupId, recordId, expectedHeadId: recordId, reason: 'Entered twice' };
  await expect(meera.send('deleteExpense', payload)).rejects.toThrow(refused('ROLE_INSUFFICIENT'));
  const mine = await create(asha, 500, asha, ravi);
  await asha.send('changeRole', { groupId, personId: meera.uid, role: 'admin' });
  // An admin may change what members wrote, but not what the owner wrote.
  await expect(
    meera.send('deleteExpense', { ...payload, recordId: mine, expectedHeadId: mine }),
  ).rejects.toThrow(refused('ROLE_INSUFFICIENT'));
  await meera.send('deleteExpense', payload);
  expect(await owes(groupId, asha, ravi)).toBe(-250);
});

test('refunds give money back, and can be undone', async () => {
  const recordId = await create(asha, 100_000, asha, ravi);
  const refund = (amount: number) =>
    asha.send('refundExpense', {
      groupId,
      recordId,
      expectedHeadId: recordId,
      amount,
      reason: 'One dish was missing',
    });
  const { entryId } = await refund(30_000);
  expect(await owes(groupId, ravi, asha)).toBe(35_000);
  expect((await record(groupId, recordId)).netShares[ravi.uid]).toBe(35_000);
  await expect(refund(70_001)).rejects.toThrow(refused('OVER_REFUND'));
  await expect(
    asha.send('deleteExpense', { groupId, recordId, expectedHeadId: recordId, reason: 'Wrong' }),
  ).rejects.toThrow(refused('HAS_REFUND'));

  await refund(70_000);
  expect(await owes(groupId, ravi, asha)).toBe(0);
  await asha.send('undoRefund', { groupId, entryId, reason: 'The dish came' });
  expect(await owes(groupId, ravi, asha)).toBe(15_000);
  await expect(
    asha.send('undoRefund', { groupId, entryId, reason: 'The dish came' }),
  ).rejects.toThrow(refused('REVERSAL_IS_FINAL'));
  expect((await record(groupId, recordId)).refunded).toBe(70_000);
});

test('comments can be written and deleted by their author', async () => {
  const recordId = await create(asha, 1000, asha, ravi);
  const { commentId } = await ravi.send('addComment', { groupId, recordId, body: 'Thanks!' });
  await expect(asha.send('deleteComment', { groupId, commentId })).rejects.toThrow(
    refused('ROLE_INSUFFICIENT'),
  );
  await ravi.send('deleteComment', { groupId, commentId });
  const comment = await db.doc(`groups/${groupId}/comments/${commentId}`).get();
  expect(comment.data()).toMatchObject({ body: '', deletedAt: expect.any(Number) });
});
