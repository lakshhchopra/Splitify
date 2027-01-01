import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

import type { PGlite } from '@electric-sql/pglite';

import { migrate } from '@/data/local/migrations';
import { Replica, type SqlDatabase } from '@/data/local/replica';
import { RemoteError, type RemoteApi } from '@/data/remote/remote-api';
import { groupChangesSchema, overviewSchema } from '@/domain/records';
import {
  debtOutstanding,
  expenseViews,
  groupBalances,
  isAffectedByEdit,
  monthlySpending,
  peopleBalances,
} from '@/domain/views';

import { createDatabase, createGroup, createUser, expense, today, type TestUser } from './database';
import { SyncEngine } from '@/data/sync/sync-engine';

/** Two or more phones, each with a real SQLite file, against the real server SQL. */

async function openPhoneDatabase(): Promise<SqlDatabase> {
  const database = new DatabaseSync(':memory:');
  const db: SqlDatabase = {
    execAsync: async (sql) => database.exec(sql),
    runAsync: async (sql, params) => database.prepare(sql).run(...params),
    getAllAsync: async <T>(sql: string) => database.prepare(sql).all() as T[],
    getFirstAsync: async <T>(sql: string) => (database.prepare(sql).get() as T) ?? null,
  };
  await migrate(db);
  return db;
}

class Phone {
  online = true;
  /** The server does the work, but its answer gets lost. */
  loseAnswers = false;
  pulls: number[] = [];

  private constructor(
    readonly user: TestUser,
    readonly engine: SyncEngine,
  ) {}

  static async create(user: TestUser): Promise<Phone> {
    let phone: Phone | undefined;
    const call = async <T>(task: () => Promise<T>): Promise<T> => {
      if (!phone!.online) throw new RemoteError('network', 'OFFLINE');
      try {
        return await task();
      } catch (error) {
        throw new RemoteError('rejected', (error as Error).message);
      }
    };
    const remote = {
      execute: async (opId, type, payload) => {
        const { result } = await call(() => user.run(type, payload, opId));
        if (phone!.loseAnswers) throw new RemoteError('network', 'TIMEOUT');
        return result;
      },
      pullOverview: async () => overviewSchema.parse(await call(() => user.overview())),
      pullGroup: async (groupId, after) => {
        phone!.pulls.push(after);
        const changes = await call(() => user.pull(groupId, after));
        return changes && groupChangesSchema.parse(changes);
      },
    } as Partial<RemoteApi> as RemoteApi;
    const replica = new Replica(await openPhoneDatabase());
    phone = new Phone(user, new SyncEngine({ replica, remote, newId: randomUUID }));
    await phone.engine.load();
    await phone.engine.sync();
    return phone;
  }

  get data() {
    return this.engine.getState().snapshot!;
  }

  owes(groupId: string, other: TestUser): number {
    return groupBalances(this.data, groupId).owes(this.user.personId, other.personId);
  }
}

let db: PGlite;
let asha: TestUser;
let ravi: TestUser;
let group: string;
let ashaPhone: Phone;
let raviPhone: Phone;

beforeAll(async () => {
  db = await createDatabase();
});
afterAll(() => db.close());

beforeEach(async () => {
  asha = await createUser(db, `A${randomUUID().slice(0, 8)}`);
  ravi = await createUser(db, `R${randomUUID().slice(0, 8)}`);
  group = await createGroup(asha, ravi);
  ashaPhone = await Phone.create(asha);
  raviPhone = await Phone.create(ravi);
});

test('an expense reaches the other phone, and only the changes are pulled', async () => {
  await ashaPhone.engine.run('create_expense', expense(group, asha, 1_001, [asha, ravi]));
  await ashaPhone.engine.sync();
  await raviPhone.engine.sync();
  const theirs = raviPhone.owes(group, asha);
  expect([500, 501]).toContain(theirs);
  expect(await ravi.owes(group)).toEqual({ [asha.personId]: theirs });
  expect(raviPhone.pulls[0]).toBe(0);
  expect(raviPhone.pulls[1]).toBeGreaterThan(0);
  const pulls = raviPhone.pulls.length;
  await raviPhone.engine.sync();
  expect(raviPhone.pulls).toHaveLength(pulls);
});

test('an offline expense waits without changing balances, then is sent once', async () => {
  ashaPhone.online = false;
  await ashaPhone.engine.run('create_expense', expense(group, asha, 1_000, [asha, ravi]));
  await ashaPhone.engine.sync();
  expect(ashaPhone.engine.getState().phase).toBe('offline');
  expect(ashaPhone.data.outbox).toMatchObject([{ state: 'pending' }]);
  expect(ashaPhone.owes(group, ravi)).toBe(0);

  ashaPhone.online = true;
  ashaPhone.loseAnswers = true;
  await ashaPhone.engine.sync();
  expect(ashaPhone.data.outbox).toMatchObject([{ state: 'pending' }]);

  ashaPhone.loseAnswers = false;
  await ashaPhone.engine.sync();
  expect(ashaPhone.data.outbox).toEqual([]);
  expect(ashaPhone.owes(group, ravi)).toBe(-500);
  expect(expenseViews(ashaPhone.data, group)).toHaveLength(1);
});

test('two offline payments of the same debt: one counts, and the other is explained', async () => {
  await asha.run('create_expense', expense(group, asha, 1_000, [asha, ravi]));
  const payment = {
    group_id: group,
    payer_id: ravi.personId,
    payee_id: asha.personId,
    amount: 500,
    method: 'cash',
    occurred_on: today(),
  };
  for (const phone of [ashaPhone, raviPhone]) {
    phone.online = false;
    await phone.engine.run('record_settlement', payment);
    await phone.engine.sync();
    phone.online = true;
  }
  await raviPhone.engine.sync();
  await ashaPhone.engine.sync();
  expect(raviPhone.owes(group, asha)).toBe(0);
  expect(ashaPhone.data.outbox).toMatchObject([
    { state: 'rejected', errorCode: 'OVER_SETTLEMENT' },
  ]);
  await ashaPhone.engine.discard(ashaPhone.data.outbox[0]!.opId);
  expect(ashaPhone.data.outbox).toEqual([]);
});

test('a removed person loses the group and its waiting items, and keeps a statement', async () => {
  raviPhone.online = false;
  await raviPhone.engine.run('create_expense', expense(group, ravi, 1_000, [asha, ravi]));
  await asha.run('remove_member', {
    group_id: group,
    person_id: ravi.personId,
    expected_version: 1,
    reason: 'Moved out',
  });
  raviPhone.online = true;
  await raviPhone.engine.sync();
  expect(raviPhone.data.groups).toEqual([]);
  expect(raviPhone.data.expenses).toEqual([]);
  expect(raviPhone.data.outbox).toEqual([]);
  expect(raviPhone.data.statements).toHaveLength(1);
  expect(await asha.owes(group)).toEqual({});
});

test('edits, refunds and deletions show the right totals', async () => {
  const { opId } = await asha.run('create_expense', expense(group, asha, 1_000, [asha, ravi]));
  await ravi.run('record_settlement', {
    group_id: group,
    payer_id: ravi.personId,
    payee_id: asha.personId,
    amount: 100,
    method: 'cash',
    occurred_on: today(),
  });
  await asha.run('revise_expense', {
    ...expense(group, asha, 2_000, [asha, ravi]),
    expense_id: opId,
    reason: 'Wrong amount',
  });
  await raviPhone.engine.sync();
  const [edited] = expenseViews(raviPhone.data, group);
  expect(edited).toMatchObject({ rootId: opId, total: 2_000, myShare: 1_000, deleted: false });
  expect(edited!.history).toHaveLength(3);
  expect(isAffectedByEdit(raviPhone.data, raviPhone.data.settlements[0]!)).toBe(true);
  expect(monthlySpending(raviPhone.data, today().slice(0, 7)).get('food')).toBe(1_000);

  const headId = edited!.head.id;
  const { opId: refundId } = await asha.run('refund_expense', {
    expense_id: headId,
    amount: 500,
    reason: 'Discount',
  });
  await raviPhone.engine.sync();
  expect(expenseViews(raviPhone.data, group)[0]).toMatchObject({ total: 1_500, myShare: 750 });

  await asha.run('reverse_expense', { expense_id: refundId, reason: 'Mistake' });
  await asha.run('reverse_expense', { expense_id: headId, reason: 'Duplicate' });
  await raviPhone.engine.sync();
  const [deleted] = expenseViews(raviPhone.data, group);
  expect(deleted).toMatchObject({ total: 0, myShare: 0, deleted: true });
  expect(raviPhone.owes(group, asha)).toBe(-100);
});

test('group and personal amounts stay separate', async () => {
  await asha.run('create_expense', expense(group, asha, 1_000, [asha, ravi]));
  const { opId } = await ravi.run('create_debt', {
    lender_id: ravi.personId,
    borrower_id: asha.personId,
    amount: 300,
    kind: 'on_behalf',
    description: 'Medicine',
    category: 'health',
    occurred_on: today(),
  });
  await ashaPhone.engine.sync();
  const debt = ashaPhone.data.debts.find(({ id }) => id === opId)!;
  expect(debtOutstanding(ashaPhone.data, debt)).toBe(300);
  const balance = peopleBalances(ashaPhone.data).find((p) => p.personId === ravi.personId);
  expect(balance).toMatchObject({
    inGroups: [{ groupId: group, amount: 500 }],
    personal: -300,
    total: 200,
  });
  expect(monthlySpending(ashaPhone.data, today().slice(0, 7)).get('health')).toBe(300);
});

test('a due bill is created once, whichever phone syncs first', async () => {
  await ashaPhone.engine.run('save_template', {
    group_id: group,
    name: 'Internet',
    mode: 'fixed',
    amount: 1_000,
    payer_id: asha.personId,
    category: 'utilities',
    split_method: 'equal',
    split_values: { [asha.personId]: 1, [ravi.personId]: 1 },
    day_of_month: 1,
    starts_on: `${today().slice(0, 8)}01`,
  });
  await Promise.all([ashaPhone.engine.sync(), raviPhone.engine.sync()]);
  await raviPhone.engine.sync();
  expect(raviPhone.data.occurrences).toHaveLength(1);
  expect(raviPhone.owes(group, asha)).toBe(500);
});

test('a command that needs a connection fails at once without one', async () => {
  ashaPhone.online = false;
  await expect(ashaPhone.engine.run('create_group', { name: 'New' })).rejects.toMatchObject({
    kind: 'network',
  });
  expect(ashaPhone.data.outbox).toEqual([]);
});
