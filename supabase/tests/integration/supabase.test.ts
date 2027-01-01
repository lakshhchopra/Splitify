import { randomUUID } from 'node:crypto';

import { createClient, type SupabaseClient } from '@supabase/supabase-js';

import { Replica } from '@/data/local/replica';
import type { RemoteApi } from '@/data/remote/remote-api';
import { createSupabaseRemote } from '@/data/remote/supabase-remote';
import { SyncEngine } from '@/data/sync/sync-engine';
import { toIsoDate } from '@/domain/dates';
import { groupBalances, personName } from '@/domain/views';

import { openPhoneDatabase } from '../phone-database';

/** The app's own data layer against a real Supabase: API, permissions, live notices and files. */

const url = process.env.API_URL ?? '';
const publishableKey = process.env.PUBLISHABLE_KEY ?? '';
const secretKey = process.env.SECRET_KEY ?? '';
const options = { auth: { persistSession: false, autoRefreshToken: false } };

interface Phone {
  readonly client: SupabaseClient;
  readonly remote: RemoteApi;
  readonly engine: SyncEngine;
  readonly me: string;
}

const clients: SupabaseClient[] = [];

async function createPhone(name: string): Promise<Phone> {
  const email = `${name}-${randomUUID()}@example.com`.toLowerCase();
  const password = randomUUID();
  const admin = createClient(url, secretKey, options);
  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (created.error) throw created.error;

  const client = createClient(url, publishableKey, options);
  clients.push(client);
  const { error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw error;
  const remote = createSupabaseRemote(client);
  await remote.acceptTerms(name);
  const replica = new Replica(await openPhoneDatabase());
  const engine = new SyncEngine({ replica, remote, newId: randomUUID });
  await engine.load();
  await engine.sync();
  return { client, remote, engine, me: engine.getState().snapshot!.me! };
}

const data = (phone: Phone) => phone.engine.getState().snapshot!;

async function waitUntil(condition: () => boolean): Promise<void> {
  for (let i = 0; i < 100 && !condition(); i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  expect(condition()).toBe(true);
}

let asha: Phone;
let ravi: Phone;
let stranger: Phone;
let group: string;

const dinner = () => ({
  group_id: group,
  total: 100_001,
  description: 'Dinner',
  category: 'food',
  occurred_on: toIsoDate(Date.now()),
  split_method: 'equal',
  split_values: { [asha.me]: 1, [ravi.me]: 1 },
  paid: { [asha.me]: 100_001 },
});

beforeAll(async () => {
  [asha, ravi, stranger] = (await Promise.all(['Asha', 'Ravi', 'Stranger'].map(createPhone))) as [
    Phone,
    Phone,
    Phone,
  ];
  group = String(
    (await asha.engine.run('create_group', { name: 'Flat', description: '' })).group_id,
  );
  const { code } = await asha.engine.run('create_invitation', { group_id: group });
  expect(await ravi.remote.previewInvitation(String(code))).toEqual({
    group_name: 'Flat',
    members: 1,
  });
  expect(await ravi.engine.run('redeem_invitation', { code })).toMatchObject({ status: 'active' });
  await asha.engine.sync();
}, 60_000);

afterAll(() => Promise.all(clients.map((client) => client.removeAllChannels())));

test('a live notice brings an expense to the other phone', async () => {
  const stop = ravi.remote.onNotice(ravi.me, () => void ravi.engine.sync());
  const states = () => ravi.client.getChannels().map((channel) => channel.state as string);
  await waitUntil(() => states().length === 1 && states().every((state) => state === 'joined'));

  await asha.engine.run('create_expense', dinner());
  await waitUntil(() => data(ravi).expenses.length === 1);
  stop();

  const owed = groupBalances(data(ravi), group).owes(ravi.me, asha.me);
  expect([50_000, 50_001]).toContain(owed);
  expect(personName(data(ravi), asha.me)).toBe('Asha');
}, 30_000);

test('nobody can listen to the notices of another person', async () => {
  const channel = stranger.client.channel(`user:${asha.me}`, { config: { private: true } });
  await stranger.client.realtime.setAuth();
  const status = await new Promise((resolve) => channel.subscribe(resolve));
  expect(status).toBe('CHANNEL_ERROR');
}, 30_000);

test('a stranger sees nothing and can write nothing', async () => {
  expect(await stranger.remote.pullGroup(group, 0)).toBeNull();
  await expect(
    stranger.engine.run('update_group', { group_id: group, name: 'Mine' }),
  ).rejects.toMatchObject({ kind: 'rejected', code: 'NOT_MEMBER' });
  for (const table of ['groups', 'group_members', 'expenses', 'expense_shares', 'settlements']) {
    const { data: rows, error } = await stranger.client.from(table).select('*');
    expect(error === null ? rows : []).toEqual([]);
  }
  const { data: people } = await stranger.client.from('people').select('id');
  expect(people).toEqual([{ id: stranger.me }]);
  const insert = await ravi.client.from('groups').insert({ name: 'x', created_by: ravi.me });
  expect(insert.error?.code).toBe('42501');
});

test('a visitor without a session is refused', async () => {
  const visitor = createSupabaseRemote(createClient(url, publishableKey, options));
  await expect(visitor.pullOverview()).rejects.toMatchObject({ kind: 'session' });
  await expect(visitor.execute(randomUUID(), 'create_group', {})).rejects.toMatchObject({
    kind: 'session',
  });
});

test('two payments at the same moment cannot pay a debt twice', async () => {
  await asha.engine.run('create_expense', {
    ...dinner(),
    total: 2_000,
    paid: { [asha.me]: 2_000 },
  });
  await asha.engine.sync();
  const owed = groupBalances(data(asha), group).owes(ravi.me, asha.me);
  const payment = {
    group_id: group,
    payer_id: ravi.me,
    payee_id: asha.me,
    amount: owed,
    method: 'upi',
    occurred_on: toIsoDate(Date.now()),
  };
  const results = await Promise.allSettled(
    Array.from({ length: 8 }, (_, i) =>
      (i % 2 === 0 ? asha : ravi).remote.execute(randomUUID(), 'record_settlement', payment),
    ),
  );
  expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
  await asha.engine.sync();
  expect(groupBalances(data(asha), group).owes(ravi.me, asha.me)).toBe(0);
}, 30_000);

test('the same request sent many times at once runs once', async () => {
  const opId = randomUUID();
  const before = data(asha).expenses.length;
  await Promise.all(
    Array.from({ length: 6 }, () => asha.remote.execute(opId, 'create_expense', dinner())),
  );
  await asha.engine.sync();
  expect(data(asha).expenses).toHaveLength(before + 1);
});

test('a receipt can be uploaded, read by the group and deleted', async () => {
  const root = data(asha).expenses[0]!.id;
  const file = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]).buffer;
  const mime = 'image/jpeg';
  const { path } = await asha.engine.run('add_receipt', {
    expense_root_id: root,
    mime,
    size: file.byteLength,
  });
  const attachment = { attachment_id: String(path).split('/')[1] };

  await expect(ravi.remote.uploadReceipt(String(path), file, mime)).rejects.toThrow();
  await expect(asha.engine.run('confirm_receipt', attachment)).rejects.toMatchObject({
    code: 'VALIDATION',
  });
  await asha.remote.uploadReceipt(String(path), file, mime);
  await asha.engine.run('confirm_receipt', attachment);

  const link = await ravi.remote.receiptUrl(String(path));
  expect((await (await fetch(link)).arrayBuffer()).byteLength).toBe(file.byteLength);
  await expect(stranger.remote.receiptUrl(String(path))).rejects.toThrow();

  await asha.engine.run('delete_receipt', attachment);
  await asha.remote.removeReceipt(String(path));
  await expect(asha.remote.receiptUrl(String(path))).rejects.toThrow();
}, 30_000);

test('an account can be deleted, and its session stops working', async () => {
  await stranger.engine.run('delete_account', {});
  await expect(
    stranger.remote.execute(randomUUID(), 'create_group', { name: 'x' }),
  ).rejects.toMatchObject({ kind: 'rejected', code: 'NO_ACCOUNT' });
});
