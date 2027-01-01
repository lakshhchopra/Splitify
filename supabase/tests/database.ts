import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { PGlite } from '@electric-sql/pglite';

/** The parts of Supabase that the migrations rely on. */
const SUPABASE_STUB = `
  create role anon; create role authenticated;
  alter default privileges in schema public grant all on functions to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  create schema auth; create schema storage; create schema realtime;
  grant usage on schema auth, storage, realtime, public to anon, authenticated;
  create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz);
  create function auth.jwt() returns jsonb language sql stable as
    $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
  create function auth.uid() returns uuid language sql stable as
    $$ select (auth.jwt() ->> 'sub')::uuid $$;
  create table storage.buckets (id text primary key, name text, public boolean,
    file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (bucket_id text, name text, metadata jsonb, primary key (bucket_id, name));
  alter table storage.objects enable row level security;
  grant all on storage.objects to authenticated;
  create table realtime.messages (topic text, event text);
  alter table realtime.messages enable row level security;
  grant select on realtime.messages to authenticated;
  create function realtime.topic() returns text language sql stable as
    $$ select current_setting('realtime.topic', true) $$;
  create function realtime.send(payload jsonb, event text, topic text, private boolean) returns void
    language sql as $$ insert into realtime.messages values (topic, event) $$;
`;

const MIGRATIONS = join(__dirname, '../migrations');

export type Json = Record<string, unknown>;

/** A signed-in person. Calls run with that person's rights, as they do through the real API. */
export class TestUser {
  personId = '';

  constructor(
    readonly db: PGlite,
    readonly userId: string,
  ) {}

  async query<T>(sql: string, params: unknown[] = [], signedInAt = Date.now()): Promise<T[]> {
    return this.db.transaction(async (tx) => {
      const claims = { sub: this.userId, amr: [{ timestamp: Math.floor(signedInAt / 1000) }] };
      await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(claims)]);
      await tx.exec('set local role authenticated');
      return (await tx.query<T>(sql, params)).rows;
    });
  }

  async run(type: string, payload: Json, opId: string = randomUUID(), signedInAt?: number) {
    const rows = await this.query<{ result: Json }>(
      'select public.execute_command($1, $2, $3) as result',
      [opId, type, JSON.stringify(payload)],
      signedInAt,
    );
    return { opId, result: rows[0]!.result };
  }

  async overview(): Promise<Record<string, any>> {
    return (await this.query<{ r: Json }>('select public.pull_overview() as r'))[0]!.r;
  }

  async pull(groupId: string, after = 0): Promise<Record<string, any> | null> {
    const sql = 'select public.pull_group($1, $2) as r';
    return (await this.query<{ r: Json | null }>(sql, [groupId, after]))[0]!.r;
  }

  /** What this person owes each other person. Negative means they are owed. */
  async owes(groupId: string): Promise<Record<string, number>> {
    const { rows } = await this.db.query<{ other: string; owed: number }>(
      'select other, owed from private.balances($1, $2)',
      [groupId, this.personId],
    );
    return Object.fromEntries(rows.map(({ other, owed }) => [other, Number(owed)]));
  }
}

export async function createDatabase(): Promise<PGlite> {
  const db = new PGlite();
  await db.exec(SUPABASE_STUB);
  for (const file of readdirSync(MIGRATIONS).sort()) {
    await db.exec(readFileSync(join(MIGRATIONS, file), 'utf8'));
  }
  return db;
}

export async function createUser(db: PGlite, name: string): Promise<TestUser> {
  const user = new TestUser(db, randomUUID());
  await db.query('insert into auth.users values ($1, $2, now())', [
    user.userId,
    `${name.toLowerCase()}@example.com`,
  ]);
  const rows = await user.query<{ id: string }>('select public.accept_terms($1) as id', [name]);
  user.personId = rows[0]!.id;
  return user;
}

/** Creates a group owned by the first person. Everyone else joins with a code. */
export async function createGroup(owner: TestUser, ...members: TestUser[]): Promise<string> {
  const { opId: groupId } = await owner.run('create_group', { name: 'Flat 4B' });
  if (members.length > 0) {
    const { result } = await owner.run('create_invitation', { group_id: groupId, max_uses: 50 });
    for (const member of members) await member.run('redeem_invitation', { code: result.code });
  }
  return groupId;
}

export const today = () => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);

export function expense(groupId: string, payer: TestUser, total: number, people: TestUser[]): Json {
  return {
    group_id: groupId,
    total,
    description: 'Dinner',
    category: 'food',
    occurred_on: today(),
    split_method: 'equal',
    split_values: Object.fromEntries(people.map(({ personId }) => [personId, 1])),
    paid: { [payer.personId]: total },
  };
}
