-- Tables, constraints and row-level security. Nobody can write to a table directly:
-- every write goes through public.execute_command (see the commands migration).

create schema private;
revoke all on schema private from public;
grant usage on schema private to authenticated;
-- PostgreSQL lets everyone run new functions by default, and that default can only be removed for
-- all schemas at once. Supabase adds its own defaults in the public schema. Every grant below is
-- explicit instead.
alter default privileges revoke execute on functions from public;
alter default privileges in schema public revoke execute on functions from anon, authenticated;

create table public.people (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references auth.users (id) on delete set null,
  display_name text not null check (char_length(display_name) between 1 and 60),
  consented_at timestamptz not null default now(),
  deleted_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.groups (
  id uuid primary key,
  name text not null check (char_length(name) between 1 and 80),
  description text not null default '' check (char_length(description) <= 500),
  require_approval boolean not null default false,
  status text not null default 'active' check (status in ('active', 'archived')),
  created_by uuid not null references public.people (id),
  change_seq bigint not null default 1,
  version integer not null default 1,
  created_at timestamptz not null default now()
);

create table public.group_members (
  group_id uuid not null references public.groups (id),
  person_id uuid not null references public.people (id),
  role text not null default 'member' check (role in ('owner', 'admin', 'member')),
  status text not null check (status in ('active', 'pending_approval', 'left', 'removed')),
  joined_at timestamptz not null default now(),
  ended_at timestamptz,
  version integer not null default 1,
  change_seq bigint not null,
  primary key (group_id, person_id)
);
create index group_members_person_idx on public.group_members (person_id);
create unique index group_members_one_owner_idx on public.group_members (group_id)
  where role = 'owner' and status = 'active';

create table public.group_invitations (
  id uuid primary key,
  group_id uuid not null references public.groups (id),
  code_hash bytea unique,
  email_hash bytea,
  created_by uuid not null references public.people (id),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  max_uses integer not null check (max_uses between 1 and 50),
  uses integer not null default 0 check (uses between 0 and max_uses),
  revoked_at timestamptz,
  check (num_nonnulls(code_hash, email_hash) = 1)
);
create index group_invitations_group_idx on public.group_invitations (group_id);
create index group_invitations_email_idx on public.group_invitations (email_hash);

-- The ledger. Rows are never changed or deleted. A correction adds a new row.
create table public.expenses (
  id uuid primary key,
  group_id uuid not null references public.groups (id),
  -- The first row of this expense. Edits, reversals and refunds all share it.
  root_id uuid not null references public.expenses (id),
  entry_kind text not null check (entry_kind in ('expense', 'revision', 'reversal', 'refund')),
  sign smallint not null check (sign in (1, -1)),
  -- The row that this reversal or refund applies to, or that this revision replaces.
  target_id uuid references public.expenses (id),
  total_minor bigint not null check (total_minor between 1 and 10000000000),
  description text not null check (char_length(description) between 1 and 200),
  note text not null default '' check (char_length(note) <= 500),
  category text not null check (category in ('food', 'groceries', 'rent', 'utilities', 'transport',
    'travel', 'entertainment', 'household', 'health', 'shopping', 'education', 'other')),
  tags text[] not null default '{}' check (cardinality(tags) <= 5),
  occurred_on date not null,
  split_method text not null
    check (split_method in ('equal', 'exact', 'percentage', 'shares', 'custom')),
  split_values jsonb not null,
  reason text check (char_length(reason) between 3 and 300),
  author_id uuid not null references public.people (id),
  created_by uuid not null references public.people (id),
  created_at timestamptz not null default now(),
  change_seq bigint not null,
  check ((entry_kind = 'expense') = (target_id is null)),
  check ((entry_kind = 'expense') = (root_id = id)),
  check (entry_kind in ('reversal') or sign = case entry_kind when 'refund' then -1 else 1 end)
);
create index expenses_group_seq_idx on public.expenses (group_id, change_seq);
create index expenses_root_idx on public.expenses (root_id);
create unique index expenses_one_reversal_idx on public.expenses (target_id)
  where entry_kind = 'reversal';
create unique index expenses_one_revision_idx on public.expenses (target_id)
  where entry_kind = 'revision';

create table public.expense_payers (
  expense_id uuid not null references public.expenses (id),
  person_id uuid not null references public.people (id),
  amount_minor bigint not null check (amount_minor > 0),
  primary key (expense_id, person_id)
);

create table public.expense_shares (
  expense_id uuid not null references public.expenses (id),
  person_id uuid not null references public.people (id),
  amount_minor bigint not null check (amount_minor >= 0),
  primary key (expense_id, person_id)
);

create table public.expense_transfers (
  expense_id uuid not null references public.expenses (id),
  debtor_id uuid not null references public.people (id),
  creditor_id uuid not null references public.people (id),
  amount_minor bigint not null check (amount_minor > 0),
  primary key (expense_id, debtor_id, creditor_id),
  check (debtor_id <> creditor_id)
);

create table public.personal_debts (
  id uuid primary key,
  lender_id uuid not null references public.people (id),
  borrower_id uuid not null references public.people (id),
  principal_minor bigint not null check (principal_minor between 1 and 10000000000),
  kind text not null check (kind in ('loan', 'on_behalf')),
  description text not null check (char_length(description) between 1 and 200),
  category text not null,
  occurred_on date not null,
  created_by uuid not null references public.people (id),
  created_at timestamptz not null default now(),
  check (lender_id <> borrower_id),
  check (created_by in (lender_id, borrower_id))
);
create index personal_debts_lender_idx on public.personal_debts (lender_id);
create index personal_debts_borrower_idx on public.personal_debts (borrower_id);

create table public.personal_debt_cancellations (
  debt_id uuid primary key references public.personal_debts (id),
  reason text not null check (char_length(reason) between 3 and 300),
  created_by uuid not null references public.people (id),
  created_at timestamptz not null default now()
);

-- A payment between two people, inside a group or against one personal debt.
create table public.settlements (
  id uuid primary key,
  group_id uuid references public.groups (id),
  debt_id uuid references public.personal_debts (id),
  payer_id uuid not null references public.people (id),
  payee_id uuid not null references public.people (id),
  amount_minor bigint not null check (amount_minor between 1 and 10000000000),
  method text not null check (method in ('cash', 'upi', 'bank', 'other')),
  reference text not null default '' check (char_length(reference) <= 100),
  note text not null default '' check (char_length(note) <= 500),
  occurred_on date not null,
  sign smallint not null check (sign in (1, -1)),
  reverses_id uuid unique references public.settlements (id),
  reason text check (char_length(reason) between 3 and 300),
  created_by uuid not null references public.people (id),
  created_at timestamptz not null default now(),
  change_seq bigint not null default 0,
  check (num_nonnulls(group_id, debt_id) = 1),
  check (payer_id <> payee_id),
  check ((sign = -1) = (reverses_id is not null)),
  check ((sign = -1) = (reason is not null))
);
create index settlements_group_seq_idx on public.settlements (group_id, change_seq);
create index settlements_debt_idx on public.settlements (debt_id);

create table public.comments (
  id uuid primary key,
  group_id uuid not null references public.groups (id),
  expense_root_id uuid not null references public.expenses (id),
  author_id uuid not null references public.people (id),
  body text not null check (char_length(body) <= 1000),
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  change_seq bigint not null
);
create index comments_group_seq_idx on public.comments (group_id, change_seq);

create table public.attachments (
  id uuid primary key,
  group_id uuid not null references public.groups (id),
  expense_root_id uuid not null references public.expenses (id),
  mime text not null check (mime in ('image/jpeg', 'image/png', 'image/webp')),
  size_bytes integer not null check (size_bytes between 1 and 5242880),
  status text not null default 'pending' check (status in ('pending', 'uploaded', 'deleted')),
  uploaded_by uuid not null references public.people (id),
  created_at timestamptz not null default now(),
  change_seq bigint not null
);
create index attachments_group_seq_idx on public.attachments (group_id, change_seq);

create table public.recurring_templates (
  id uuid primary key,
  group_id uuid not null references public.groups (id),
  name text not null check (char_length(name) between 1 and 60),
  mode text not null check (mode in ('fixed', 'variable')),
  -- The amount of a fixed bill, or an optional hint for a variable one.
  amount_minor bigint check (amount_minor between 1 and 10000000000),
  payer_id uuid not null references public.people (id),
  category text not null,
  split_method text not null,
  split_values jsonb not null,
  day_of_month integer not null check (day_of_month between 1 and 31),
  starts_on date not null,
  ends_on date check (ends_on >= starts_on),
  -- No bill is created for a due date before this day. Resuming moves it, so pauses are not filled.
  generate_from date not null,
  state text not null default 'active' check (state in ('active', 'paused', 'ended')),
  created_by uuid not null references public.people (id),
  created_at timestamptz not null default now(),
  version integer not null default 1,
  change_seq bigint not null,
  check (mode = 'variable' or amount_minor is not null)
);
create index recurring_templates_group_seq_idx on public.recurring_templates (group_id, change_seq);

create table public.recurring_occurrences (
  id uuid primary key default gen_random_uuid(),
  template_id uuid not null references public.recurring_templates (id),
  group_id uuid not null references public.groups (id),
  due_date date not null,
  state text not null check (state in ('pending_amount', 'needs_review', 'posted', 'skipped')),
  expense_id uuid unique references public.expenses (id),
  change_seq bigint not null,
  unique (template_id, due_date),
  check ((state = 'posted') = (expense_id is not null))
);
create index recurring_occurrences_group_seq_idx
  on public.recurring_occurrences (group_id, change_seq);

-- What a person owed and was owed on the day they left. Only that person can read it.
create table public.final_statements (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id),
  person_id uuid not null references public.people (id),
  group_name text not null,
  balances jsonb not null,
  created_at timestamptz not null default now()
);
create index final_statements_person_idx on public.final_statements (person_id);

create table public.audit_events (
  id bigint generated always as identity primary key,
  group_id uuid references public.groups (id),
  actor_id uuid not null references public.people (id),
  action text not null,
  entity_id uuid,
  reason text,
  created_at timestamptz not null default now()
);
create index audit_events_group_idx on public.audit_events (group_id, id desc);

create table private.idempotency_keys (
  person_id uuid not null,
  op_id uuid not null,
  request_hash bytea not null,
  result jsonb,
  created_at timestamptz not null default now(),
  primary key (person_id, op_id)
);

create table private.rate_limits (
  person_id uuid not null,
  bucket text not null,
  window_start timestamptz not null,
  hits integer not null,
  primary key (person_id, bucket)
);

create table private.app_config (
  singleton boolean primary key default true check (singleton),
  min_version_code integer not null default 1,
  email_salt bytea not null default sha256(uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid()))
);
insert into private.app_config default values;

-- Ledger protection -------------------------------------------------------------------------

create function private.reject_change() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'Ledger rows cannot be changed or deleted';
end $$;

do $$
declare t text;
begin
  foreach t in array array['expenses', 'expense_payers', 'expense_shares', 'expense_transfers',
    'settlements', 'personal_debts', 'personal_debt_cancellations', 'audit_events'] loop
    execute format('create trigger insert_only before update or delete or truncate on public.%I
      for each statement execute function private.reject_change()', t);
  end loop;
end $$;

-- Checked at commit, when all rows of the expense exist.
create function private.check_expense_balance() returns trigger
language plpgsql security definer set search_path = '' as $$
declare paid bigint; shared bigint; mismatches integer;
begin
  select coalesce(sum(amount_minor), 0) into paid
    from public.expense_payers where expense_id = new.id;
  select coalesce(sum(amount_minor), 0) into shared
    from public.expense_shares where expense_id = new.id;
  select count(*) into mismatches from (
    select person_id, sum(amount) as difference from (
      select person_id, amount_minor as amount from public.expense_payers where expense_id = new.id
      union all
      select person_id, -amount_minor from public.expense_shares where expense_id = new.id
      union all
      select debtor_id, amount_minor from public.expense_transfers where expense_id = new.id
      union all
      select creditor_id, -amount_minor from public.expense_transfers where expense_id = new.id
    ) as movements group by person_id having sum(amount) <> 0
  ) as unbalanced;
  if paid <> new.total_minor or shared <> new.total_minor or mismatches > 0 then
    raise exception using message = 'VALIDATION', detail = 'The expense does not balance';
  end if;
  return null;
end $$;

create constraint trigger balanced after insert on public.expenses
  deferrable initially deferred for each row execute function private.check_expense_balance();

-- Who is asking -----------------------------------------------------------------------------

create function private.me() returns uuid
language sql stable security definer set search_path = '' as $$
  select id from public.people where user_id = auth.uid() and deleted_at is null
$$;

create function private.is_member(p_group uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.group_members
    where group_id = p_group and person_id = private.me() and status = 'active')
$$;

create function private.is_manager(p_group uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.group_members
    where group_id = p_group and person_id = private.me() and status = 'active'
      and role in ('owner', 'admin'))
$$;

create function private.can_see_person(p_person uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_person = private.me()
    or exists (select 1 from public.group_members mine
      join public.group_members theirs using (group_id)
      where mine.person_id = private.me() and mine.status = 'active'
        and theirs.person_id = p_person)
    or exists (select 1 from public.personal_debts
      where (lender_id = private.me() and borrower_id = p_person)
        or (borrower_id = private.me() and lender_id = p_person))
$$;

create function private.is_debt_party(p_debt uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.personal_debts
    where id = p_debt and private.me() in (lender_id, borrower_id))
$$;

create function private.can_see_expense(p_expense uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_member(group_id) from public.expenses where id = p_expense
$$;

-- Row-level security: read access only ------------------------------------------------------

do $$
declare t text;
begin
  foreach t in array array['people', 'groups', 'group_members', 'group_invitations', 'expenses',
    'expense_payers', 'expense_shares', 'expense_transfers', 'personal_debts',
    'personal_debt_cancellations', 'settlements', 'comments', 'attachments', 'recurring_templates',
    'recurring_occurrences', 'final_statements', 'audit_events'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    if t not in ('people', 'group_invitations') then
      execute format('grant select on public.%I to authenticated', t);
    end if;
  end loop;
end $$;
-- Account links and invitation hashes are never readable.
grant select (id, display_name, deleted_at, created_at) on public.people to authenticated;
grant select (id, group_id, created_by, created_at, expires_at, max_uses, uses, revoked_at)
  on public.group_invitations to authenticated;

create policy read_known on public.people for select to authenticated
  using (private.can_see_person(id));
create policy read_member on public.groups for select to authenticated
  using (private.is_member(id));
create policy read_member on public.group_members for select to authenticated
  using (private.is_member(group_id));
create policy read_manager on public.group_invitations for select to authenticated
  using (private.is_manager(group_id));
create policy read_member on public.expenses for select to authenticated
  using (private.is_member(group_id));
create policy read_member on public.expense_payers for select to authenticated
  using (private.can_see_expense(expense_id));
create policy read_member on public.expense_shares for select to authenticated
  using (private.can_see_expense(expense_id));
create policy read_member on public.expense_transfers for select to authenticated
  using (private.can_see_expense(expense_id));
create policy read_party on public.personal_debts for select to authenticated
  using (private.me() in (lender_id, borrower_id));
create policy read_party on public.personal_debt_cancellations for select to authenticated
  using (private.is_debt_party(debt_id));
create policy read_involved on public.settlements for select to authenticated
  using (case when group_id is null then private.is_debt_party(debt_id)
    else private.is_member(group_id) end);
create policy read_member on public.comments for select to authenticated
  using (private.is_member(group_id));
create policy read_member on public.attachments for select to authenticated
  using (private.is_member(group_id));
create policy read_member on public.recurring_templates for select to authenticated
  using (private.is_member(group_id));
create policy read_member on public.recurring_occurrences for select to authenticated
  using (private.is_member(group_id));
create policy read_own on public.final_statements for select to authenticated
  using (person_id = private.me());
create policy read_manager on public.audit_events for select to authenticated
  using (private.is_manager(group_id) or actor_id = private.me());

grant execute on function private.me(), private.is_member(uuid), private.is_manager(uuid),
  private.can_see_person(uuid), private.is_debt_party(uuid), private.can_see_expense(uuid)
  to authenticated;
