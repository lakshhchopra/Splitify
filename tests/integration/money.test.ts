import { addDays } from '@domain';

import {
  dinner,
  expectSound,
  makeGroup,
  owes,
  read,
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
  await asha.send('createExpense', dinner(groupId, asha, 20_000, asha, ravi));
});
afterEach(() => expectSound(groupId));

const pay = (who: Person, amount: number, payer = ravi, payee = asha) =>
  who.send('recordSettlement', {
    groupId,
    payerId: payer.uid,
    payeeId: payee.uid,
    amount,
    method: 'upi',
    reference: '',
    note: '',
    occurredOn: today,
  });

test('a payment reduces the debt, and deleting it brings the debt back', async () => {
  const { settlementId } = await pay(ravi, 4_000);
  expect(await owes(groupId, ravi, asha)).toBe(6_000);
  await asha.send('deleteSettlement', { groupId, settlementId, reason: 'It never arrived' });
  expect(await owes(groupId, ravi, asha)).toBe(10_000);
  await expect(
    asha.send('deleteSettlement', { groupId, settlementId, reason: 'It never arrived' }),
  ).rejects.toThrow(refused('REVERSAL_IS_FINAL'));
});

test('nobody can pay more than they owe, or record the payment of others', async () => {
  await expect(pay(ravi, 10_001)).rejects.toThrow(refused('OVER_SETTLEMENT'));
  await expect(pay(asha, 1, asha, ravi)).rejects.toThrow(refused('OVER_SETTLEMENT'));
  await expect(pay(meera, 100)).rejects.toThrow(refused('ROLE_INSUFFICIENT'));
});

test('two payments of the full amount at the same time: one wins', async () => {
  const results = await Promise.allSettled([pay(ravi, 10_000), pay(asha, 10_000)]);
  expect(results.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
  expect(await owes(groupId, ravi, asha)).toBe(0);
});

test('with simplified debts, one payment can clear a chain, and the person between can leave', async () => {
  // Ravi owes Asha 10,000. Asha owes Meera 10,000. So only Ravi and Meera matter.
  await meera.send('createExpense', dinner(groupId, meera, 10_000, asha));
  await expect(pay(ravi, 4_000, ravi, meera)).rejects.toThrow(refused('OVER_SETTLEMENT'));
  await asha.send('updateGroup', {
    groupId,
    name: 'Flat 302',
    description: '',
    requireApproval: false,
    simplify: true,
    expectedVersion: 1,
  });
  await expect(pay(ravi, 10_001, ravi, meera)).rejects.toThrow(refused('OVER_SETTLEMENT'));
  const { settlementId } = await pay(ravi, 4_000, ravi, meera);
  expect(await owes(groupId, ravi, asha)).toBe(6_000);
  expect(await owes(groupId, asha, meera)).toBe(6_000);
  await expectSound(groupId);
  await meera.send('deleteSettlement', { groupId, settlementId, reason: 'It never arrived' });
  expect(await owes(groupId, asha, meera)).toBe(10_000);

  await asha.send('transferOwnership', {
    groupId,
    personId: meera.uid,
    groupName: 'Flat 302',
  });
  await asha.send('leaveGroup', { groupId });
  expect(await owes(groupId, ravi, meera)).toBe(10_000);
  expect(await owes(groupId, ravi, asha)).toBe(0);
});

describe('personal debts', () => {
  const lend = async () =>
    (
      await asha.send('createDebt', {
        personId: ravi.uid,
        iOwe: false,
        kind: 'loan',
        amount: 5_000,
        description: 'Cash',
        category: 'other',
        occurredOn: addDays(today, -400),
      })
    ).debtId as string;
  const repay = (who: Person, debtId: string, amount: number) =>
    who.send('recordRepayment', { debtId, amount, method: 'cash', occurredOn: today });
  const debt = (id: string) =>
    read<{ repaid: number; status: string; lenderId: string }>(`personalDebts/${id}`);

  test('can be repaid in parts, and never change the group', async () => {
    const debtId = await lend();
    expect(await debt(debtId)).toMatchObject({ lenderId: asha.uid, status: 'open' });
    const { entryId } = await repay(ravi, debtId, 2_000);
    await expect(repay(ravi, debtId, 3_001)).rejects.toThrow(refused('OVER_SETTLEMENT'));
    await repay(asha, debtId, 3_000);
    expect(await debt(debtId)).toMatchObject({ repaid: 5_000, status: 'settled' });
    await ravi.send('deleteRepayment', { debtId, entryId, reason: 'Wrong entry' });
    expect(await debt(debtId)).toMatchObject({ repaid: 3_000, status: 'open' });
    expect(await owes(groupId, ravi, asha)).toBe(10_000);
  });

  test('two repayments at the same time cannot exceed the debt', async () => {
    const debtId = await lend();
    const results = await Promise.allSettled([
      repay(ravi, debtId, 4_000),
      repay(asha, debtId, 4_000),
    ]);
    expect(results.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
  });

  test('can be deleted by the person who wrote it, while nothing is repaid', async () => {
    const debtId = await lend();
    const reason = 'Was a gift';
    await expect(ravi.send('cancelDebt', { debtId, reason })).rejects.toThrow(
      refused('ROLE_INSUFFICIENT'),
    );
    const { entryId } = await repay(ravi, debtId, 100);
    await expect(asha.send('cancelDebt', { debtId, reason })).rejects.toThrow(
      refused('HAS_REPAYMENTS'),
    );
    await ravi.send('deleteRepayment', { debtId, entryId, reason: 'Wrong entry' });
    await asha.send('cancelDebt', { debtId, reason });
    expect((await debt(debtId)).status).toBe('cancelled');
  });

  test('are private, and need a shared group', async () => {
    const debtId = await lend();
    await expect(repay(meera, debtId, 1)).rejects.toThrow(refused('NOT_FOUND'));
    const stranger = await signUp('Stranger');
    await expect(
      stranger.send('createDebt', {
        personId: asha.uid,
        iOwe: false,
        kind: 'loan',
        amount: 1,
        description: 'Spam',
        category: 'other',
        occurredOn: today,
      }),
    ).rejects.toThrow(refused('VALIDATION'));
  });
});
