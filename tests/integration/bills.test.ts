import { addDays, addMonths, toIsoDate, type Occurrence, type Template } from '@domain';

import { postAllDueBills, reconcile } from '../../functions/src/jobs';
import {
  db,
  equalSplit,
  expectSound,
  makeGroup,
  owes,
  read,
  refused,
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

const bill = (change: object = {}) => ({
  groupId,
  name: 'Internet',
  mode: 'fixed' as const,
  amount: 90_000,
  category: 'utilities' as const,
  payerId: asha.uid,
  ...equalSplit(asha, ravi, meera),
  dayOfMonth: 1,
  startsOn: `${addMonths(today.slice(0, 7), -2)}-01`,
  endsOn: null,
  templateId: null,
  expectedVersion: null,
  ...change,
});
const occurrences = async () =>
  (await db.collection(`groups/${groupId}/occurrences`).orderBy('dueOn').get()).docs.map((row) => ({
    id: row.id,
    ...(row.data() as Occurrence),
  }));
const template = (id: string) => read<Template>(`groups/${groupId}/templates/${id}`);

test('a bill that started earlier posts every past month, once', async () => {
  const { templateId } = await asha.send('saveTemplate', bill());
  expect((await occurrences()).map(({ state }) => state)).toEqual(['posted', 'posted', 'posted']);
  expect(await owes(groupId, ravi, asha)).toBe(90_000);
  await Promise.all([postAllDueBills(db), postAllDueBills(db)]);
  expect(await occurrences()).toHaveLength(3);

  // The job next month.
  const nextMonth = Date.parse(`${addMonths(today.slice(0, 7), 1)}-02T00:00:00Z`);
  expect(toIsoDate(nextMonth) > today).toBe(true);
  expect(await postAllDueBills(db, nextMonth)).toEqual([]);
  expect(await occurrences()).toHaveLength(4);
  expect((await template(templateId)).nextDueOn).toBe(`${addMonths(today.slice(0, 7), 2)}-01`);
});

test('a bill with a changing amount waits for someone to enter it', async () => {
  await asha.send('saveTemplate', bill({ mode: 'variable', amount: null }));
  const waiting = await occurrences();
  expect(waiting.map(({ state }) => state)).toEqual(Array(3).fill('pendingAmount'));
  expect(await owes(groupId, ravi, asha)).toBe(0);
  const occurrenceId = waiting[0]?.id ?? '';
  await ravi.send('confirmOccurrence', { groupId, occurrenceId, amount: 30_000 });
  expect(await owes(groupId, ravi, asha)).toBe(10_000);
  await expect(
    meera.send('confirmOccurrence', { groupId, occurrenceId, amount: 30_000 }),
  ).rejects.toThrow(refused('REVERSAL_IS_FINAL'));
  const skip = { groupId, occurrenceId: waiting[1]?.id ?? '', reason: 'No bill came' };
  await expect(ravi.send('skipOccurrence', skip)).rejects.toThrow(refused('ROLE_INSUFFICIENT'));
  await asha.send('skipOccurrence', skip);
  expect((await occurrences())[1]?.state).toBe('skipped');
});

test('someone who left is never billed silently', async () => {
  await meera.send('leaveGroup', { groupId });
  await expect(asha.send('saveTemplate', bill())).rejects.toThrow(refused('VALIDATION'));
  const { templateId } = await asha.send('saveTemplate', bill(equalSplit(asha, ravi)));
  await asha.send('recordSettlement', {
    groupId,
    payerId: ravi.uid,
    payeeId: asha.uid,
    amount: await owes(groupId, ravi, asha),
    method: 'upi',
    reference: '',
    note: '',
    occurredOn: today,
  });
  await ravi.send('leaveGroup', { groupId });
  await postAllDueBills(db, Date.parse(`${addMonths(today.slice(0, 7), 1)}-02T00:00:00Z`));
  const last = (await occurrences()).at(-1);
  expect(last).toMatchObject({ templateId, state: 'needsReview' });
  expect(await owes(groupId, ravi, asha)).toBe(0);
});

test('pausing, changing and ending', async () => {
  const startsOn = addDays(today, 1);
  const { templateId } = await asha.send('saveTemplate', bill({ startsOn }));
  const state = (next: 'active' | 'paused' | 'ended') =>
    asha.send('setTemplateState', { groupId, templateId, state: next });
  await state('paused');
  const later = Date.parse(`${addMonths(today.slice(0, 7), 2)}-02T00:00:00Z`);
  await postAllDueBills(db, later);
  expect(await occurrences()).toEqual([]);
  await state('active');
  const { version } = await template(templateId);
  const change = bill({ startsOn, templateId, expectedVersion: version, amount: 120_000 });
  await asha.send('saveTemplate', change);
  await expect(asha.send('saveTemplate', change)).rejects.toThrow(refused('VERSION_CONFLICT'));
  await expect(ravi.send('saveTemplate', bill())).rejects.toThrow(refused('ROLE_INSUFFICIENT'));
  await state('ended');
  await expect(state('active')).rejects.toThrow(refused('REVERSAL_IS_FINAL'));
});

test('the nightly check finds a wrong balance', async () => {
  await asha.send('saveTemplate', bill());
  const balances = db.doc(`groups/${groupId}/state/balances`);
  const good = (await balances.get()).data() as object;
  await balances.update({ pairs: {} });
  expect((await reconcile(db)).get(groupId)).toEqual(['stored balances']);
  await balances.set(good);
});
