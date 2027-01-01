import { randomUUID } from 'node:crypto';

import type { PGlite } from '@electric-sql/pglite';

import { createDatabase, createGroup, createUser, expense, today, type TestUser } from './database';

let db: PGlite;
let asha: TestUser; // owner
let ravi: TestUser; // admin
let meera: TestUser; // member
let kabir: TestUser; // member
let outsider: TestUser;
let group: string;

beforeAll(async () => {
  db = await createDatabase();
});
afterAll(() => db.close());

beforeEach(async () => {
  [asha, ravi, meera, kabir, outsider] = (await Promise.all(
    ['Asha', 'Ravi', 'Meera', 'Kabir', 'Outsider'].map((name) => createUser(db, name)),
  )) as [TestUser, TestUser, TestUser, TestUser, TestUser];
  await db.query('update auth.users set email = id || $1', ['@example.com']);
  group = await createGroup(asha, ravi, meera, kabir);
  await asha.run('change_role', member(ravi, { role: 'admin' }));
});

const member = (user: TestUser, extra = {}) => ({
  group_id: group,
  person_id: user.personId,
  expected_version: 1,
  ...extra,
});
const pay = (payer: TestUser, payee: TestUser, amount: number) => ({
  group_id: group,
  payer_id: payer.personId,
  payee_id: payee.personId,
  amount,
  method: 'upi',
  occurred_on: today(),
});
const debt = (lender: TestUser, borrower: TestUser, amount: number) => ({
  lender_id: lender.personId,
  borrower_id: borrower.personId,
  amount,
  kind: 'loan',
  description: 'Taxi',
  category: 'other',
  occurred_on: today(),
});

describe('direct access', () => {
  test('nobody can write to a table, and signed-out people can do nothing', async () => {
    const { rows } = await db.query<{ grantee: string; privilege_type: string }>(
      `select distinct grantee, privilege_type from information_schema.role_table_grants
       where table_schema in ('public', 'private') and grantee in ('anon', 'authenticated', 'PUBLIC')
         and table_name not in ('objects')`,
    );
    expect(rows).toEqual([{ grantee: 'authenticated', privilege_type: 'SELECT' }]);

    const functions = await db.query<{ name: string }>(
      `select p.proname as name from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname in ('public', 'private') and has_function_privilege('anon', p.oid, 'execute')`,
    );
    expect(functions.rows).toEqual([{ name: 'app_health' }]);
  });

  test('every table has row-level security, and every definer function a fixed search path', async () => {
    const open = await db.query(
      `select relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`,
    );
    expect(open.rows).toEqual([]);
    const unsafe = await db.query(
      `select proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname in ('public', 'private') and (proconfig is null
         or not proconfig::text like '%search_path=%')`,
    );
    expect(unsafe.rows).toEqual([]);
  });

  test('account links, invitation hashes and server internals cannot be read', async () => {
    for (const sql of [
      'select user_id from public.people',
      'select code_hash from public.group_invitations',
      'select * from private.app_config',
      "select private.hash_email('a@b.co')",
      "select private.run_command(null, null, 'create_group', '{}')",
    ]) {
      await expect(asha.query(sql)).rejects.toThrow('permission denied');
    }
  });

  test('the ledger cannot be changed, even by the database owner', async () => {
    await asha.run('create_expense', expense(group, asha, 100, [asha, ravi]));
    await expect(db.exec('update public.expenses set total_minor = 1')).rejects.toThrow('Ledger');
    await expect(db.exec('delete from public.expense_shares')).rejects.toThrow('Ledger');
  });

  test('an unbalanced expense is refused at commit', async () => {
    const { opId } = await asha.run('create_expense', expense(group, asha, 100, [asha, ravi]));
    await expect(
      db.query(
        `insert into public.expense_payers select $1, person_id, 1 from public.group_members
         where group_id = $2 and role = 'admin'`,
        [opId, group],
      ),
    ).resolves.toBeDefined(); // Only the owner of the database could do this...
    await expect(
      db.query(
        `insert into public.expenses select (jsonb_populate_record(e, jsonb_build_object(
          'id', $2::text, 'root_id', $2::text))).* from public.expenses e where id = $1`,
        [opId, randomUUID()],
      ),
    ).rejects.toThrow('VALIDATION'); // ...and a new row without payers still fails.
  });
});

describe('access to a group', () => {
  test('only active members can read it', async () => {
    const { opId } = await asha.run('create_expense', expense(group, asha, 100, [asha, ravi]));
    expect((await meera.pull(group))!.expenses).toHaveLength(1);

    const reads = async (user: TestUser) => [
      await user.pull(group),
      (await user.query('select id from public.expenses where group_id = $1', [group])).length,
      (await user.query('select * from public.expense_shares where expense_id = $1', [opId]))
        .length,
      (await user.overview()).groups.length,
    ];
    expect(await reads(outsider)).toEqual([null, 0, 0, 0]);

    await asha.run('remove_member', member(meera, { reason: 'Moved out' }));
    expect(await reads(meera)).toEqual([null, 0, 0, 0]);
    for (const [type, payload] of [
      ['create_expense', expense(group, meera, 100, [meera, asha])],
      ['add_comment', { expense_root_id: opId, body: 'Hi' }],
      ['record_settlement', pay(meera, asha, 1)],
    ] as const) {
      await expect(meera.run(type, payload)).rejects.toThrow('NOT_MEMBER');
    }
  });

  test('an outsider cannot run any group command', async () => {
    for (const type of [
      'update_group',
      'set_group_archived',
      'create_invitation',
      'remove_member',
      'change_role',
      'leave_group',
      'decide_join',
      'save_template',
      'generate_bills',
    ]) {
      await expect(outsider.run(type, member(meera, { reason: 'Because' }))).rejects.toThrow(
        'NOT_MEMBER',
      );
    }
  });

  test('the role decides who may manage people', async () => {
    const reason = 'Moved out';
    await expect(meera.run('remove_member', member(kabir, { reason }))).rejects.toThrow(
      'ROLE_INSUFFICIENT',
    );
    await expect(ravi.run('change_role', member(kabir, { role: 'admin' }))).rejects.toThrow(
      'ROLE_INSUFFICIENT',
    );
    await expect(ravi.run('remove_member', member(asha, { reason }))).rejects.toThrow(
      'ROLE_INSUFFICIENT',
    );
    await expect(
      ravi.run('set_group_archived', { group_id: group, archived: true }),
    ).rejects.toThrow('ROLE_INSUFFICIENT');
    await expect(asha.run('remove_member', member(ravi, { reason }))).rejects.toThrow(
      'VERSION_CONFLICT',
    );
    await asha.run('remove_member', member(ravi, { reason, expected_version: 2 }));
    await expect(ravi.pull(group)).resolves.toBeNull();
  });

  test('a removed person gets a final statement that only they can read', async () => {
    await asha.run('create_expense', expense(group, asha, 1_000, [asha, kabir]));
    await asha.run('remove_member', member(kabir, { reason: 'Moved out' }));
    const { statements } = await kabir.overview();
    expect(statements).toHaveLength(1);
    expect(statements[0]).toMatchObject({
      group_name: 'Flat 4B',
      balances: [{ person_id: asha.personId, name: 'Asha', owed: 500 }],
    });
    expect((await asha.overview()).statements).toEqual([]);
    // The debt remains, and the active person can record its payment.
    await asha.run('record_settlement', pay(kabir, asha, 500));
    expect(await kabir.owes(group)).toEqual({});
  });

  test('leaving needs a zero balance, and the owner must hand over first', async () => {
    await asha.run('create_expense', expense(group, asha, 1_000, [asha, kabir]));
    await expect(kabir.run('leave_group', { group_id: group })).rejects.toThrow('BALANCE_NOT_ZERO');
    await expect(asha.run('leave_group', { group_id: group })).rejects.toThrow(
      'OWNER_MUST_TRANSFER',
    );
    await meera.run('leave_group', { group_id: group });
    await expect(meera.pull(group)).resolves.toBeNull();
  });

  test('ownership moves only after a fresh sign-in and a typed confirmation', async () => {
    const payload = member(meera, { confirmation: 'Flat 4B' });
    const hourAgo = Date.now() - 3_600_000;
    await expect(asha.run('transfer_ownership', payload, undefined, hourAgo)).rejects.toThrow(
      'FRESH_SIGN_IN',
    );
    await expect(asha.run('transfer_ownership', { ...payload, confirmation: 'x' })).rejects.toThrow(
      'VALIDATION',
    );
    await asha.run('transfer_ownership', payload);
    const roles = (await meera.pull(group))!.members.map((m: any) => [m.person_id, m.role]);
    expect(Object.fromEntries(roles)).toMatchObject({
      [meera.personId]: 'owner',
      [asha.personId]: 'admin',
    });
  });

  test('an archived group is read-only until the owner reopens it', async () => {
    await asha.run('set_group_archived', { group_id: group, archived: true });
    await expect(meera.run('create_expense', expense(group, meera, 100, [meera]))).rejects.toThrow(
      'GROUP_ARCHIVED',
    );
    expect((await meera.pull(group))!.group.status).toBe('archived');
    await asha.run('set_group_archived', { group_id: group, archived: false });
    await meera.run('create_expense', expense(group, meera, 100, [meera]));
  });
});

describe('invitations', () => {
  const invite = async (extra = {}) =>
    (await asha.run('create_invitation', { group_id: group, ...extra })).result.code as string;

  test('a code works in any format, until its uses run out or it is revoked', async () => {
    const code = await invite({ max_uses: 1 });
    expect(code).toMatch(/^[2-9A-HJ-NP-Z]{12}$/);
    const typed = `${code.slice(0, 4).toLowerCase()}-${code.slice(4)}`;
    const preview = (who: TestUser, text: string) =>
      who.query<{ r: unknown }>('select public.preview_invitation($1) as r', [text]);
    expect((await preview(outsider, typed))[0]!.r).toEqual({ group_name: 'Flat 4B', members: 4 });
    expect((await outsider.run('redeem_invitation', { code: typed })).result.status).toBe('active');

    const late = await createUser(db, 'Late');
    expect((await late.run('redeem_invitation', { code })).result.status).toBe('invalid');

    const { opId, result } = await asha.run('create_invitation', { group_id: group });
    await asha.run('revoke_invitation', { invitation_id: opId });
    expect((await late.run('redeem_invitation', { code: result.code })).result.status).toBe(
      'invalid',
    );
  });

  test('guessing codes is limited', async () => {
    for (let i = 0; i < 20; i++) await outsider.run('redeem_invitation', { code: `GUESS${i}` });
    await expect(outsider.run('redeem_invitation', { code: 'GUESS' })).rejects.toThrow(
      'RATE_LIMITED',
    );
  });

  test('an email invitation reaches only that address', async () => {
    await invite({ email: ` ${outsider.userId.toUpperCase()}@Example.com ` });
    expect((await kabir.overview()).invitations).toEqual([]);
    const [invitation] = (await outsider.overview()).invitations;
    expect(invitation).toMatchObject({ group_name: 'Flat 4B', status: 'invited' });
    const late = await createUser(db, 'Late');
    const payload = { invitation_id: invitation.id };
    expect((await late.run('redeem_invitation', payload)).result.status).toBe('invalid');
    expect((await outsider.run('redeem_invitation', payload)).result.status).toBe('active');
  });

  test('with approval on, a new person sees nothing until accepted', async () => {
    const settings = {
      group_id: group,
      name: 'Flat 4B',
      require_approval: true,
      expected_version: 1,
    };
    await asha.run('update_group', settings);
    await expect(asha.run('update_group', settings)).rejects.toThrow('VERSION_CONFLICT');
    await outsider.run('redeem_invitation', { code: await invite() });
    expect(await outsider.pull(group)).toBeNull();
    expect((await outsider.overview()).invitations).toMatchObject([{ status: 'waiting' }]);
    await expect(meera.run('decide_join', member(outsider, { approve: true }))).rejects.toThrow(
      'ROLE_INSUFFICIENT',
    );
    await ravi.run('decide_join', member(outsider, { approve: true }));
    expect(await outsider.pull(group)).not.toBeNull();
  });
});

describe('expenses', () => {
  test('only the people who took part owe a share', async () => {
    await asha.run('create_expense', expense(group, asha, 60_000, [asha, ravi]));
    expect(await ravi.owes(group)).toEqual({ [asha.personId]: 30_000 });
    expect(await meera.owes(group)).toEqual({});
  });

  test('a retry adds nothing, and a reused ID with other content is refused', async () => {
    const opId = randomUUID();
    const payload = expense(group, asha, 1_000, [asha, ravi]);
    await asha.run('create_expense', payload, opId);
    await asha.run('create_expense', payload, opId);
    expect(await ravi.owes(group)).toEqual({ [asha.personId]: 500 });
    await expect(asha.run('create_expense', { ...payload, total: 2 }, opId)).rejects.toThrow(
      'IDEMPOTENCY_CONFLICT',
    );
  });

  test.each([
    ['payers that do not add up', { total: 99 }],
    ['a fraction of a paisa', { total: 100.5 }],
    ['zero', { total: 0 }],
    ['an unknown category', { category: 'bribes' }],
    ['a date in the far past', { occurred_on: '2020-01-01' }],
    ['a date that is not a date', { occurred_on: 'soon' }],
    ['no description', { description: '  ' }],
  ])('refuses %s', async (_name, change) => {
    const payload = { ...expense(group, asha, 100, [asha, ravi]), ...change };
    await expect(asha.run('create_expense', payload)).rejects.toThrow('VALIDATION');
  });

  test('refuses someone who is not an active member', async () => {
    await expect(
      asha.run('create_expense', expense(group, asha, 100, [asha, outsider])),
    ).rejects.toThrow('VALIDATION');
  });

  test('an edit replaces the amounts, needs a reason, and uses the latest version', async () => {
    const { opId } = await meera.run(
      'create_expense',
      expense(group, meera, 1_000, [meera, kabir]),
    );
    const edit = {
      ...expense(group, meera, 1_200, [meera, kabir]),
      expense_id: opId,
      reason: 'Wrong bill',
    };
    await expect(kabir.run('revise_expense', edit)).rejects.toThrow('ROLE_INSUFFICIENT');
    await expect(meera.run('revise_expense', { ...edit, reason: '' })).rejects.toThrow(
      'VALIDATION',
    );
    const { opId: head } = await ravi.run('revise_expense', edit); // an admin, for a member's expense
    expect(await kabir.owes(group)).toEqual({ [meera.personId]: 600 });
    await expect(meera.run('revise_expense', edit)).rejects.toThrow('VERSION_CONFLICT');
    await meera.run('revise_expense', {
      ...edit,
      expense_id: head,
      total: 800,
      paid: { [meera.personId]: 800 },
    });
    expect(await kabir.owes(group)).toEqual({ [meera.personId]: 400 });
  });

  test("an admin cannot change the owner's expense", async () => {
    const { opId } = await asha.run('create_expense', expense(group, asha, 100, [asha, kabir]));
    await expect(ravi.run('reverse_expense', { expense_id: opId, reason: 'Nope' })).rejects.toThrow(
      'ROLE_INSUFFICIENT',
    );
  });

  test('an edit may keep a person who has left since', async () => {
    const { opId } = await asha.run('create_expense', expense(group, asha, 1_000, [asha, kabir]));
    await asha.run('remove_member', member(kabir, { reason: 'Moved out' }));
    await asha.run('revise_expense', {
      ...expense(group, asha, 800, [asha, kabir]),
      expense_id: opId,
      reason: 'Fixed',
    });
    expect(await kabir.owes(group)).toEqual({ [asha.personId]: 400 });
  });

  test('refunds are limited, can be undone, and block an edit until then', async () => {
    const { opId } = await asha.run('create_expense', expense(group, asha, 1_000, [asha, kabir]));
    const refund = { expense_id: opId, amount: 600, reason: 'Returned' };
    const { opId: refundId } = await asha.run('refund_expense', refund);
    expect(await kabir.owes(group)).toEqual({ [asha.personId]: 200 });
    await expect(asha.run('refund_expense', refund)).rejects.toThrow('OVER_REFUND');
    await expect(asha.run('reverse_expense', { expense_id: opId, reason: 'Oops' })).rejects.toThrow(
      'HAS_REFUNDS',
    );
    await asha.run('reverse_expense', { expense_id: refundId, reason: 'Oops' });
    expect(await kabir.owes(group)).toEqual({ [asha.personId]: 500 });
    const { opId: reversal } = await asha.run('reverse_expense', {
      expense_id: opId,
      reason: 'Oops',
    });
    expect(await kabir.owes(group)).toEqual({});
    await expect(
      asha.run('reverse_expense', { expense_id: reversal, reason: 'Oops' }),
    ).rejects.toThrow('REVERSAL_IS_FINAL');
    await expect(asha.run('reverse_expense', { expense_id: opId, reason: 'Oops' })).rejects.toThrow(
      'VERSION_CONFLICT',
    );
  });

  test('a pull returns only what changed', async () => {
    const before = (await meera.pull(group))!.group.change_seq;
    await asha.run('create_expense', expense(group, asha, 100, [asha, ravi]));
    const changes = (await meera.pull(group, before))!;
    expect(changes.expenses).toHaveLength(1);
    expect(changes.expenses[0].shares).toEqual({ [asha.personId]: 50, [ravi.personId]: 50 });
    expect(changes.members).toEqual([]);
  });
});

describe('payments and personal debts', () => {
  test('a payment cannot exceed the debt, and undoing it restores the debt', async () => {
    await asha.run('create_expense', expense(group, asha, 1_000, [asha, ravi]));
    await expect(ravi.run('record_settlement', pay(ravi, asha, 501))).rejects.toThrow(
      'OVER_SETTLEMENT',
    );
    await expect(asha.run('record_settlement', pay(asha, ravi, 1))).rejects.toThrow(
      'OVER_SETTLEMENT',
    );
    await expect(meera.run('record_settlement', pay(ravi, asha, 1))).rejects.toThrow(
      'ROLE_INSUFFICIENT',
    );
    const { opId } = await ravi.run('record_settlement', pay(ravi, asha, 500));
    expect(await ravi.owes(group)).toEqual({});
    const undo = { settlement_id: opId, reason: 'Bounced' };
    await expect(meera.run('reverse_settlement', undo)).rejects.toThrow('ROLE_INSUFFICIENT');
    await asha.run('reverse_settlement', undo);
    expect(await ravi.owes(group)).toEqual({ [asha.personId]: 500 });
    await expect(asha.run('reverse_settlement', undo)).rejects.toThrow('VERSION_CONFLICT');
  });

  test('a personal debt is visible to its two people only', async () => {
    const { opId } = await asha.run('create_debt', debt(asha, ravi, 1_000));
    expect((await ravi.overview()).debts).toMatchObject([{ id: opId, principal_minor: 1_000 }]);
    expect((await meera.overview()).debts).toEqual([]);
    const repay = { debt_id: opId, amount: 400, method: 'cash', occurred_on: today() };
    await expect(meera.run('record_repayment', repay)).rejects.toThrow('NOT_MEMBER');
    await ravi.run('record_repayment', repay);
    await expect(ravi.run('record_repayment', { ...repay, amount: 601 })).rejects.toThrow(
      'OVER_SETTLEMENT',
    );
    await expect(asha.run('cancel_debt', { debt_id: opId, reason: 'Gift' })).rejects.toThrow(
      'HAS_REPAYMENTS',
    );
    expect((await meera.overview()).repayments).toEqual([]);
    expect((await ravi.overview()).repayments).toHaveLength(1);
    expect(await ravi.owes(group)).toEqual({});
  });

  test('a debt needs a shared group and must include the caller', async () => {
    await expect(asha.run('create_debt', debt(asha, outsider, 1))).rejects.toThrow(
      'NO_SHARED_GROUP',
    );
    await expect(asha.run('create_debt', debt(ravi, meera, 1))).rejects.toThrow('VALIDATION');
  });
});

describe('recurring bills', () => {
  const monthStart = `${today().slice(0, 8)}01`;
  const bill = (extra = {}) => ({
    group_id: group,
    name: 'Internet',
    mode: 'fixed',
    amount: 90_000,
    payer_id: asha.personId,
    category: 'utilities',
    split_method: 'equal',
    split_values: { [asha.personId]: 1, [ravi.personId]: 1 },
    day_of_month: 1,
    starts_on: monthStart,
    ...extra,
  });
  const occurrences = async () => (await asha.pull(group))!.occurrences;

  test('a fixed bill is added once per due date', async () => {
    await expect(meera.run('save_template', bill())).rejects.toThrow('ROLE_INSUFFICIENT');
    await asha.run('save_template', bill());
    for (let i = 0; i < 3; i++) await kabir.run('generate_bills', { group_id: group });
    expect(await occurrences()).toMatchObject([{ state: 'posted', due_date: monthStart }]);
    expect(await ravi.owes(group)).toEqual({ [asha.personId]: 45_000 });
  });

  test('a variable bill waits for its amount', async () => {
    await asha.run('save_template', bill({ mode: 'variable', amount: null }));
    await asha.run('generate_bills', { group_id: group });
    const [occurrence] = await occurrences();
    expect(occurrence.state).toBe('pending_amount');
    expect(await ravi.owes(group)).toEqual({});
    const confirm = { occurrence_id: occurrence.id, amount: 5_000 };
    await kabir.run('confirm_occurrence', confirm);
    expect(await ravi.owes(group)).toEqual({ [asha.personId]: 2_500 });
    await expect(kabir.run('confirm_occurrence', confirm)).rejects.toThrow('VERSION_CONFLICT');
  });

  test('a bill waits for review when someone in it has left', async () => {
    const { opId } = await asha.run(
      'save_template',
      bill({ split_values: { [kabir.personId]: 1 } }),
    );
    await asha.run('remove_member', member(kabir, { reason: 'Moved out' }));
    await asha.run('generate_bills', { group_id: group });
    const [occurrence] = await occurrences();
    expect(occurrence.state).toBe('needs_review');
    const confirm = { occurrence_id: occurrence.id, amount: 90_000 };
    await expect(asha.run('confirm_occurrence', confirm)).rejects.toThrow('VALIDATION');
    await asha.run('save_template', bill({ template_id: opId, expected_version: 1 }));
    await asha.run('confirm_occurrence', confirm);
    expect(await ravi.owes(group)).toEqual({ [asha.personId]: 45_000 });
  });

  test('a paused bill creates nothing, and a skipped one never posts', async () => {
    const { opId } = await asha.run('save_template', bill());
    await asha.run('set_template_state', {
      template_id: opId,
      state: 'paused',
      expected_version: 1,
    });
    await asha.run('generate_bills', { group_id: group });
    expect(await occurrences()).toEqual([]);
    await asha.run('save_template', bill({ mode: 'variable' }));
    await asha.run('generate_bills', { group_id: group });
    const [occurrence] = await occurrences();
    await asha.run('skip_occurrence', { occurrence_id: occurrence.id, reason: 'On holiday' });
    expect(await occurrences()).toMatchObject([{ state: 'skipped' }]);
  });
});

describe('comments and receipts', () => {
  test('only the author can delete a comment', async () => {
    const { opId: root } = await asha.run('create_expense', expense(group, asha, 100, [asha]));
    const { opId } = await kabir.run('add_comment', {
      expense_root_id: root,
      body: 'Was this lunch?',
    });
    await expect(asha.run('delete_comment', { comment_id: opId })).rejects.toThrow(
      'ROLE_INSUFFICIENT',
    );
    await kabir.run('delete_comment', { comment_id: opId });
    expect((await asha.pull(group))!.comments).toMatchObject([{ body: '' }]);
  });

  test('a receipt goes through its own path and counts only after the file arrives', async () => {
    const { opId: root } = await asha.run('create_expense', expense(group, asha, 100, [asha]));
    const { opId, result } = await kabir.run('add_receipt', {
      expense_root_id: root,
      mime: 'image/jpeg',
      size: 1_000,
    });
    const upload = (user: TestUser, path: unknown) =>
      user.query(`insert into storage.objects values ('receipts', $1, $2)`, [
        path,
        JSON.stringify({ size: 1_000, mimetype: 'image/jpeg' }),
      ]);
    const visible = async (user: TestUser) =>
      (await user.query('select name from storage.objects')).length;

    await expect(kabir.run('confirm_receipt', { attachment_id: opId })).rejects.toThrow(
      'VALIDATION',
    );
    await expect(meera.run('confirm_receipt', { attachment_id: opId })).rejects.toThrow(
      'NOT_MEMBER',
    );
    await expect(upload(meera, result.path)).rejects.toThrow('row-level security');
    await expect(upload(kabir, `${group}/${randomUUID()}`)).rejects.toThrow('row-level security');
    await upload(kabir, result.path);
    expect(await visible(meera)).toBe(0);
    await kabir.run('confirm_receipt', { attachment_id: opId });
    expect([await visible(meera), await visible(outsider)]).toEqual([1, 0]);
    await expect(meera.run('delete_receipt', { attachment_id: opId })).rejects.toThrow(
      'ROLE_INSUFFICIENT',
    );
    await ravi.run('delete_receipt', { attachment_id: opId });
    expect(await visible(meera)).toBe(0);
    await ravi.query('delete from storage.objects where name = $1', [result.path]);
    await asha.run('remove_member', member(kabir, { reason: 'Moved out' }));
    expect(await visible(kabir)).toBe(0);
  });
});

describe('accounts', () => {
  test('deletion is blocked by debts and owned groups, then removes the personal data', async () => {
    await asha.run('create_expense', expense(group, asha, 1_000, [asha, kabir]));
    await expect(kabir.run('delete_account', {})).rejects.toThrow('ACCOUNT_DELETE_BLOCKED');
    await expect(asha.run('delete_account', {})).rejects.toThrow('ACCOUNT_DELETE_BLOCKED');
    await kabir.run('record_settlement', pay(kabir, asha, 500));
    await expect(
      kabir.run('delete_account', {}, undefined, Date.now() - 3_600_000),
    ).rejects.toThrow('FRESH_SIGN_IN');
    await kabir.run('delete_account', {});
    await expect(kabir.run('create_group', { name: 'Again' })).rejects.toThrow('NO_ACCOUNT');
    const names = (await asha.overview()).people.map((person: any) => person.name);
    expect(names).toContain('Former member');
    expect(names).not.toContain('Kabir');
    expect((await db.query('select 1 from auth.users where id = $1', [kabir.userId])).rows).toEqual(
      [],
    );
    expect(await asha.owes(group)).toEqual({});
  });

  test('live notices reach members and nobody else', async () => {
    await db.exec('delete from realtime.messages');
    await asha.run('create_expense', expense(group, asha, 100, [asha, ravi]));
    const { rows } = await db.query<{ topic: string }>(
      'select distinct topic from realtime.messages',
    );
    expect(rows.map(({ topic }) => topic).sort()).toEqual(
      [asha, ravi, meera, kabir].map(({ personId }) => `user:${personId}`).sort(),
    );
    const listen = (user: TestUser, topic: string) =>
      user.query(
        `select set_config('realtime.topic', $1, true), (select count(*)::int from realtime.messages) as n`,
        [topic],
      );
    expect(await listen(outsider, `user:${asha.personId}`)).toMatchObject([{ n: 0 }]);
  });

  test('managers can read the audit log, and members only their own entries', async () => {
    await kabir.run('create_expense', expense(group, kabir, 100, [kabir]));
    const actions = async (user: TestUser) =>
      (
        await user.query<{ action: string }>(
          'select action from public.audit_events where group_id = $1 order by id',
          [group],
        )
      ).map(({ action }) => action);
    expect(await actions(ravi)).toContain('change_role');
    expect(await actions(kabir)).toEqual(['redeem_invitation', 'create_expense']);
    expect(await actions(outsider)).toEqual([]);
  });
});
