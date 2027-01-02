import { randomUUID } from 'node:crypto';

import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

import type { Balances, CommandInput, CommandName, ExpenseRecord } from '@domain';
import { Ledger, toIsoDate } from '@domain';

import type { Actor } from '../../functions/src/context';
import { ask, execute } from '../../functions/src/execute';
import { checkGroup } from '../../functions/src/jobs';

process.env.FIRESTORE_EMULATOR_HOST ??= '127.0.0.1:8080';
if (getApps().length === 0) initializeApp({ projectId: 'demo-splitify' });
export const db = getFirestore();
export const today = toIsoDate(Date.now());

/** A signed-in person who sends commands, as the browser would. */
export class Person {
  readonly actor: Actor;
  constructor(readonly name: string) {
    const uid = `${name}-${randomUUID().slice(0, 8)}`;
    this.actor = { uid, email: `${uid}@example.com`, authTime: Date.now() };
  }
  get uid() {
    return this.actor.uid;
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- each command has its own result
  send<K extends CommandName>(
    type: K,
    payload: CommandInput<K>,
    opId = randomUUID(),
  ): Promise<any> {
    return execute(db, this.actor, { opId, type, payload });
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- each question has its own answer
  ask(type: string, payload: object = {}): Promise<any> {
    return ask(db, this.actor, { type, payload });
  }
}

export async function signUp(name: string): Promise<Person> {
  const person = new Person(name);
  await person.send('completeOnboarding', { displayName: name, isAdult: true, consent: true });
  return person;
}

export const makeToken = () =>
  Buffer.from(randomUUID() + randomUUID())
    .toString('base64url')
    .slice(0, 43);

export async function invite(owner: Person, groupId: string, maxUses = 5): Promise<string> {
  const { hashToken } = await import('../../functions/src/commands/groups');
  const token = makeToken();
  const tokenHash = hashToken(token);
  await owner.send('createInvitation', { kind: 'link', groupId, tokenHash, days: 7, maxUses });
  return token;
}

/** A flat with these people. The first one is the owner. */
export async function makeGroup(...names: string[]) {
  const people = await Promise.all(names.map(signUp));
  const owner = people[0] as Person;
  const { groupId } = await owner.send('createGroup', { name: 'Flat 302', description: '' });
  const token = await invite(owner, groupId, 50);
  for (const person of people.slice(1)) await person.send('redeemInvitation', { token });
  return { groupId: groupId as string, people };
}

export const equalSplit = (...people: Person[]) => ({
  splitMethod: 'equal' as const,
  splitInput: Object.fromEntries(people.map(({ uid }) => [uid, 1])),
});

export const dinner = (groupId: string, payer: Person, total: number, ...people: Person[]) => ({
  groupId,
  total,
  description: 'Dinner',
  note: '',
  category: 'food' as const,
  tags: [],
  occurredOn: today,
  paid: { [payer.uid]: total },
  ...equalSplit(...people),
});

export async function read<T>(path: string): Promise<T> {
  return (await db.doc(path).get()).data() as T;
}
export const record = (groupId: string, recordId: string) =>
  read<ExpenseRecord>(`groups/${groupId}/records/${recordId}`);

export async function owes(groupId: string, debtor: Person, creditor: Person): Promise<number> {
  const balances = await read<Balances | undefined>(`groups/${groupId}/state/balances`);
  return new Ledger(balances?.pairs).owes(debtor.uid, creditor.uid);
}

/** The stored balances must always equal a replay of the whole ledger. */
export async function expectSound(groupId: string): Promise<void> {
  expect(await checkGroup(db, groupId)).toEqual([]);
}

export const refused = (code: string) => expect.objectContaining({ code });
