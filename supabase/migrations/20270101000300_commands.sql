-- Every write. public.execute_command identifies the caller, makes retries safe, runs one
-- command and records it in the audit log, all in one transaction.

-- Payload helpers ---------------------------------------------------------------------------

create function private.txt(p jsonb, p_key text, p_min integer, p_max integer) returns text
language plpgsql immutable set search_path = '' as $$
declare value text := btrim(coalesce(p ->> p_key, ''));
begin
  if char_length(value) not between p_min and p_max then
    perform private.fail('VALIDATION', p_key || ' has the wrong length');
  end if;
  return value;
end $$;

create function private.amount(p jsonb, p_key text) returns bigint
language plpgsql immutable set search_path = '' as $$
declare value numeric;
begin
  if jsonb_typeof(p -> p_key) is distinct from 'number' then
    perform private.fail('VALIDATION', p_key || ' must be a number');
  end if;
  value := (p ->> p_key)::numeric;
  if value <> trunc(value) or value not between 1 and 10000000000 then
    perform private.fail('VALIDATION', p_key || ' is out of range');
  end if;
  return value::bigint;
end $$;

create function private.day(p jsonb, p_key text, p_days_back integer, p_days_ahead integer)
returns date language plpgsql stable set search_path = '' as $$
declare value date := (p ->> p_key)::date;
begin
  if value is null or value < private.today() - p_days_back
    or value > private.today() + p_days_ahead then
    perform private.fail('VALIDATION', p_key || ' is out of range');
  end if;
  return value;
end $$;

-- Membership --------------------------------------------------------------------------------

-- Locks the group, so that writes in one group happen one after another, then checks the caller.
create function private.enter_group(p_me uuid, p_group uuid, p_roles text[] default null,
  p_archived_allowed boolean default false) returns text
language plpgsql set search_path = '' as $$
declare group_status text; my_role text;
begin
  select status into group_status from public.groups where id = p_group for update;
  select role into my_role from public.group_members
    where group_id = p_group and person_id = p_me and status = 'active' for update;
  if my_role is null then
    perform private.fail('NOT_MEMBER');
  end if;
  if group_status = 'archived' and not p_archived_allowed then
    perform private.fail('GROUP_ARCHIVED');
  end if;
  if p_roles is not null and my_role <> all (p_roles) then
    perform private.fail('ROLE_INSUFFICIENT');
  end if;
  return my_role;
end $$;

-- Takes the next change number. Needs the group lock, so numbers follow commit order.
create function private.next_seq(p_group uuid) returns bigint
language sql set search_path = '' as $$
  update public.groups set change_seq = change_seq + 1 where id = p_group returning change_seq
$$;

create function private.check_version(p_expected jsonb, p_actual integer) returns void
language plpgsql immutable set search_path = '' as $$
begin
  if (p_expected #>> '{}')::integer is distinct from p_actual then
    perform private.fail('VERSION_CONFLICT');
  end if;
end $$;

create function private.hit_rate_limit(p_me uuid, p_bucket text, p_limit integer,
  p_window interval) returns void
language plpgsql set search_path = '' as $$
declare current_hits integer;
begin
  insert into private.rate_limits as r values (p_me, p_bucket, now(), 1)
  on conflict (person_id, bucket) do update set
    hits = case when r.window_start < now() - p_window then 1 else r.hits + 1 end,
    window_start = case when r.window_start < now() - p_window then now() else r.window_start end
  returning hits into current_hits;
  if current_hits > p_limit then
    perform private.fail('RATE_LIMITED');
  end if;
end $$;

-- Sensitive actions need a sign-in from the last ten minutes. A token refresh does not count.
create function private.require_fresh_sign_in() returns void
language plpgsql stable set search_path = '' as $$
declare signed_in_at numeric;
begin
  select max((entry ->> 'timestamp')::numeric) into signed_in_at
    from jsonb_array_elements(coalesce(auth.jwt() -> 'amr', '[]'::jsonb)) as entry;
  if signed_in_at is null or signed_in_at < extract(epoch from now()) - 600 then
    perform private.fail('FRESH_SIGN_IN_REQUIRED');
  end if;
end $$;

create function private.add_member(p_group uuid, p_person uuid, p_status text) returns void
language plpgsql set search_path = '' as $$
declare seq bigint := private.next_seq(p_group);
begin
  insert into public.group_members as m (group_id, person_id, role, status, change_seq)
    values (p_group, p_person, 'member', p_status, seq)
  on conflict (group_id, person_id) do update set role = 'member', status = excluded.status,
    joined_at = now(), ended_at = null, version = m.version + 1, change_seq = excluded.change_seq;
end $$;

create function private.end_membership(p_group uuid, p_person uuid, p_status text) returns void
language plpgsql set search_path = '' as $$
declare seq bigint;
begin
  insert into public.final_statements (group_id, person_id, group_name, balances)
    select g.id, p_person, g.name, coalesce((select jsonb_agg(jsonb_build_object(
        'person_id', b.other, 'name', p.display_name, 'owed', b.owed))
      from private.balances(p_group, p_person) b join public.people p on p.id = b.other), '[]')
    from public.groups g where g.id = p_group;
  seq := private.next_seq(p_group);
  update public.group_members set status = p_status, role = 'member', ended_at = now(),
    version = version + 1, change_seq = seq
    where group_id = p_group and person_id = p_person;
end $$;

-- Account and groups ------------------------------------------------------------------------

create function private.cmd_update_profile(p_me uuid, p jsonb) returns jsonb
language plpgsql set search_path = '' as $$
begin
  update public.people set display_name = private.txt(p, 'name', 1, 60) where id = p_me;
  return '{}';
end $$;

create function private.cmd_create_group(p_me uuid, p_op uuid, p jsonb) returns jsonb
language plpgsql set search_path = '' as $$
begin
  perform private.hit_rate_limit(p_me, 'create_group', 20, '1 day');
  insert into public.groups (id, name, description, created_by) values
    (p_op, private.txt(p, 'name', 1, 80), private.txt(p, 'description', 0, 500), p_me);
  insert into public.group_members (group_id, person_id, role, status, change_seq)
    values (p_op, p_me, 'owner', 'active', 1);
  return jsonb_build_object('group_id', p_op);
end $$;

create function private.cmd_update_group(p_me uuid, p jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare gid uuid := (p ->> 'group_id')::uuid; seq bigint;
begin
  perform private.enter_group(p_me, gid, '{owner,admin}');
  perform private.check_version(p -> 'expected_version', (select version from public.groups where id = gid));
  seq := private.next_seq(gid);
  update public.groups set name = private.txt(p, 'name', 1, 80),
    description = private.txt(p, 'description', 0, 500),
    require_approval = (p ->> 'require_approval')::boolean, version = version + 1 where id = gid;
  return '{}';
end $$;

create function private.cmd_set_group_archived(p_me uuid, p jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare gid uuid := (p ->> 'group_id')::uuid; seq bigint;
begin
  perform private.enter_group(p_me, gid, '{owner}', true);
  seq := private.next_seq(gid);
  update public.groups set version = version + 1,
    status = case when (p ->> 'archived')::boolean then 'archived' else 'active' end where id = gid;
  return '{}';
end $$;

-- Invitations -------------------------------------------------------------------------------

-- Twelve characters without look-alikes: 60 random bits. Only the hash is stored.
create function private.new_invitation_code() returns text
language plpgsql volatile set search_path = '' as $$
declare
  alphabet constant text := '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  random bytea := sha256(uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid()));
  code text := '';
begin
  for i in 0..11 loop
    code := code || substr(alphabet, get_byte(random, i) % 32 + 1, 1);
  end loop;
  return code;
end $$;

create function private.hash_code(p_code text) returns bytea
language sql immutable set search_path = '' as $$
  select sha256(convert_to(regexp_replace(upper(coalesce(p_code, '')), '[^0-9A-Z]', '', 'g'), 'UTF8'))
$$;

create function private.hash_email(p_email text) returns bytea
language sql stable set search_path = '' as $$
  select sha256(email_salt || convert_to(lower(btrim(p_email)), 'UTF8')) from private.app_config
$$;

-- The hash of the caller's own verified email address.
create function private.my_email_hash() returns bytea
language sql stable security definer set search_path = '' as $$
  select private.hash_email(email) from auth.users
    where id = auth.uid() and email_confirmed_at is not null
$$;

create function private.is_open(p_invitation public.group_invitations) returns boolean
language sql stable set search_path = '' as $$
  select p_invitation.revoked_at is null and p_invitation.expires_at > now()
    and p_invitation.uses < p_invitation.max_uses
$$;

create function private.cmd_create_invitation(p_me uuid, p_op uuid, p jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  gid uuid := (p ->> 'group_id')::uuid;
  email text := nullif(btrim(coalesce(p ->> 'email', '')), '');
  days integer := coalesce((p ->> 'days')::integer, 7);
  code text;
begin
  perform private.enter_group(p_me, gid, '{owner,admin}');
  perform private.hit_rate_limit(p_me, 'create_invitation', 20, '1 day');
  if days not between 1 and 14 or (email is not null and email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') then
    perform private.fail('VALIDATION', 'The invitation is not valid');
  end if;
  if email is null then
    code := private.new_invitation_code();
  end if;
  insert into public.group_invitations
      (id, group_id, code_hash, email_hash, created_by, expires_at, max_uses)
    values (p_op, gid, case when email is null then private.hash_code(code) end,
      case when email is not null then private.hash_email(email) end, p_me,
      now() + make_interval(days => days),
      case when email is null then coalesce((p ->> 'max_uses')::integer, 5) else 1 end);
  return jsonb_build_object('code', code);
end $$;

create function private.cmd_revoke_invitation(p_me uuid, p jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare invitation public.group_invitations;
begin
  select * into invitation from public.group_invitations where id = (p ->> 'invitation_id')::uuid;
  perform private.enter_group(p_me, invitation.group_id, '{owner,admin}', true);
  update public.group_invitations set revoked_at = now()
    where id = invitation.id and revoked_at is null;
  return '{}';
end $$;

-- Finds an open invitation by code, or by ID when it was sent to the caller's own email address.
create function private.find_invitation(p jsonb) returns public.group_invitations
language sql stable set search_path = '' as $$
  select i from public.group_invitations i join public.groups g on g.id = i.group_id
  where g.status = 'active' and private.is_open(i) and case
    when p ? 'code' then i.code_hash = private.hash_code(p ->> 'code')
    else i.id = (p ->> 'invitation_id')::uuid and i.email_hash = private.my_email_hash() end
$$;

-- An invalid code is a normal result, not an error: an error would undo the attempt counter.
create function private.cmd_redeem_invitation(p_me uuid, p jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare invitation public.group_invitations; current_status text; new_status text;
begin
  perform private.hit_rate_limit(p_me, 'use_invitation', 20, '1 hour');
  invitation := private.find_invitation(p);
  if invitation.id is null then
    return jsonb_build_object('status', 'invalid');
  end if;
  perform 1 from public.groups where id = invitation.group_id for update;
  -- Read again under the lock: another person may have used the last place.
  invitation := private.find_invitation(p);
  if invitation.id is null then
    return jsonb_build_object('status', 'invalid');
  end if;

  select status into current_status from public.group_members
    where group_id = invitation.group_id and person_id = p_me;
  if current_status in ('active', 'pending_approval') then
    return jsonb_build_object('status', current_status, 'group_id', invitation.group_id);
  end if;
  select case when require_approval then 'pending_approval' else 'active' end into new_status
    from public.groups where id = invitation.group_id;
  update public.group_invitations set uses = uses + 1 where id = invitation.id;
  perform private.add_member(invitation.group_id, p_me, new_status);
  return jsonb_build_object('status', new_status, 'group_id', invitation.group_id);
end $$;

-- Members -----------------------------------------------------------------------------------

create function private.cmd_decide_join(p_me uuid, p jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare gid uuid := (p ->> 'group_id')::uuid; seq bigint;
begin
  perform private.enter_group(p_me, gid, '{owner,admin}');
  seq := private.next_seq(gid);
  update public.group_members set version = version + 1, change_seq = seq,
    status = case when (p ->> 'approve')::boolean then 'active' else 'removed' end,
    joined_at = now(), ended_at = case when (p ->> 'approve')::boolean then null else now() end
    where group_id = gid and person_id = (p ->> 'person_id')::uuid and status = 'pending_approval';
  if not found then
    perform private.fail('VERSION_CONFLICT');
  end if;
  return '{}';
end $$;

-- Reads another active member, and checks that the caller saw their current state.
create function private.target_member(p_me uuid, p_group uuid, p jsonb) returns text
language plpgsql set search_path = '' as $$
declare target public.group_members;
begin
  select * into target from public.group_members where group_id = p_group
    and person_id = (p ->> 'person_id')::uuid and person_id <> p_me and status = 'active' for update;
  perform private.check_version(p -> 'expected_version', target.version);
  return target.role;
end $$;

create function private.cmd_change_role(p_me uuid, p jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare gid uuid := (p ->> 'group_id')::uuid; seq bigint;
begin
  perform private.enter_group(p_me, gid, '{owner}');
  perform private.target_member(p_me, gid, p);
  if p ->> 'role' not in ('admin', 'member') then
    perform private.fail('VALIDATION', 'Unknown role');
  end if;
  seq := private.next_seq(gid);
  update public.group_members set role = p ->> 'role', version = version + 1, change_seq = seq
    where group_id = gid and person_id = (p ->> 'person_id')::uuid;
  return '{}';
end $$;

create function private.cmd_remove_member(p_me uuid, p jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare gid uuid := (p ->> 'group_id')::uuid; my_role text; target_role text;
begin
  my_role := private.enter_group(p_me, gid, '{owner,admin}');
  target_role := private.target_member(p_me, gid, p);
  if target_role = 'owner' or (my_role = 'admin' and target_role <> 'member') then
    perform private.fail('ROLE_INSUFFICIENT');
  end if;
  perform private.txt(p, 'reason', 3, 300);
  perform private.end_membership(gid, (p ->> 'person_id')::uuid, 'removed');
  return '{}';
end $$;

create function private.cmd_leave_group(p_me uuid, p jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare gid uuid := (p ->> 'group_id')::uuid;
begin
  if private.enter_group(p_me, gid, null, true) = 'owner' then
    perform private.fail('OWNER_MUST_TRANSFER');
  end if;
  if exists (select 1 from private.balances(gid, p_me)) then
    perform private.fail('BALANCE_NOT_ZERO');
  end if;
  perform private.end_membership(gid, p_me, 'left');
  return '{}';
end $$;

create function private.cmd_transfer_ownership(p_me uuid, p jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare gid uuid := (p ->> 'group_id')::uuid; seq bigint;
begin
  perform private.require_fresh_sign_in();
  perform private.enter_group(p_me, gid, '{owner}');
  perform private.target_member(p_me, gid, p);
  if btrim(coalesce(p ->> 'confirmation', '')) <> (select name from public.groups where id = gid) then
    perform private.fail('VALIDATION', 'The group name does not match');
  end if;
  seq := private.next_seq(gid);
  update public.group_members set role = 'admin', version = version + 1, change_seq = seq
    where group_id = gid and person_id = p_me;
  update public.group_members set role = 'owner', version = version + 1, change_seq = seq
    where group_id = gid and person_id = (p ->> 'person_id')::uuid;
  return '{}';
end $$;

-- Expenses ----------------------------------------------------------------------------------

-- New records may include active members only. An edit may also keep people who have left since.
create function private.check_participants(p_group uuid, p_people jsonb, p_previous uuid) returns void
language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from jsonb_object_keys(p_people) as person
    where not exists (select 1 from public.group_members where group_id = p_group
        and person_id = person::uuid and status = 'active')
      and not exists (select 1 from public.expense_shares
        where expense_id = p_previous and person_id = person::uuid)
      and not exists (select 1 from public.expense_payers
        where expense_id = p_previous and person_id = person::uuid)) then
    perform private.fail('VALIDATION', 'Everyone in an expense must be an active member');
  end if;
end $$;

-- Writes one ledger row with its payers, shares and direct debts.
create function private.write_expense(p_row public.expenses, p_paid jsonb, p_shares jsonb)
returns void language plpgsql set search_path = '' as $$
begin
  insert into public.expenses select (p_row).*;
  insert into public.expense_payers select p_row.id, key::uuid, value::bigint
    from jsonb_each_text(p_paid) where value::bigint > 0;
  insert into public.expense_shares select p_row.id, key::uuid, value::bigint
    from jsonb_each_text(p_shares);
  insert into public.expense_transfers select p_row.id, debtor, creditor, amount
    from private.attribute(p_paid, p_shares);
end $$;

create function private.people_amounts(p_expense uuid, p_table text) returns jsonb
language sql stable set search_path = '' as $$
  select case p_table
    when 'payers' then (select jsonb_object_agg(person_id, amount_minor)
      from public.expense_payers where expense_id = p_expense)
    else (select jsonb_object_agg(person_id, amount_minor)
      from public.expense_shares where expense_id = p_expense) end
$$;

-- Fills a new expense or revision from what the person entered.
create function private.post_expense(p_me uuid, p_id uuid, p_group uuid, p_seq bigint, p jsonb,
  p_previous public.expenses default null) returns void
language plpgsql set search_path = '' as $$
declare r public.expenses; shares jsonb;
begin
  r.id := p_id;
  r.group_id := p_group;
  r.root_id := coalesce(p_previous.root_id, p_id);
  r.entry_kind := case when p_previous.id is null then 'expense' else 'revision' end;
  r.sign := 1;
  r.target_id := p_previous.id;
  r.total_minor := private.amount(p, 'total');
  r.description := private.txt(p, 'description', 1, 200);
  r.note := private.txt(p, 'note', 0, 500);
  r.category := p ->> 'category';
  select coalesce(array_agg(distinct lower(btrim(tag))), '{}') into r.tags
    from jsonb_array_elements_text(coalesce(p -> 'tags', '[]'::jsonb)) as tag
    where char_length(btrim(tag)) between 1 and 30;
  r.occurred_on := (p ->> 'occurred_on')::date;
  if r.occurred_on is distinct from p_previous.occurred_on then
    r.occurred_on := private.day(p, 'occurred_on', 366, 1);
  end if;
  r.split_method := p ->> 'split_method';
  r.split_values := p -> 'split_values';
  r.reason := p ->> 'reason';
  r.author_id := coalesce(p_previous.author_id, p_me);
  r.created_by := p_me;
  r.created_at := now();
  r.change_seq := p_seq;

  shares := private.compute_shares(r.total_minor, r.split_method, r.split_values);
  perform private.check_values(p -> 'paid', 1);
  if private.sum_values(p -> 'paid') <> r.total_minor then
    perform private.fail('VALIDATION', 'The payers must add up to the total');
  end if;
  perform private.check_participants(p_group, shares || (p -> 'paid'), p_previous.id);
  perform private.write_expense(r, p -> 'paid', shares);
end $$;

create function private.cmd_create_expense(p_me uuid, p_op uuid, p jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare gid uuid := (p ->> 'group_id')::uuid;
begin
  perform private.enter_group(p_me, gid);
  perform private.post_expense(p_me, p_op, gid, private.next_seq(gid), p - 'reason');
  return '{}';
end $$;

-- Opens an existing row for a correction: the author, the owner, or an admin for members' records.
create function private.enter_expense(p_me uuid, p_expense uuid) returns public.expenses
language plpgsql set search_path = '' as $$
declare r public.expenses; my_role text; author_role text;
begin
  select * into r from public.expenses where id = p_expense;
  my_role := private.enter_group(p_me, r.group_id);
  select role into author_role from public.group_members
    where group_id = r.group_id and person_id = r.author_id and status = 'active';
  if r.author_id <> p_me and my_role <> 'owner'
    and not (my_role = 'admin' and coalesce(author_role, 'member') = 'member') then
    perform private.fail('ROLE_INSUFFICIENT');
  end if;
  return r;
end $$;

create function private.is_reversed(p_expense uuid) returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from public.expenses where target_id = p_expense and entry_kind = 'reversal')
$$;

create function private.refunded(p_expense uuid) returns bigint
language sql stable set search_path = '' as $$
  select coalesce(sum(total_minor), 0)::bigint from public.expenses r
    where target_id = p_expense and entry_kind = 'refund' and not private.is_reversed(r.id)
$$;

-- Adds a row that cancels another row exactly.
create function private.reverse_row(p_me uuid, p_id uuid, p_target public.expenses, p_seq bigint,
  p_reason text) returns void
language plpgsql set search_path = '' as $$
declare r public.expenses := p_target;
begin
  r.id := p_id;
  r.entry_kind := 'reversal';
  r.sign := -p_target.sign;
  r.target_id := p_target.id;
  r.reason := p_reason;
  r.created_by := p_me;
  r.created_at := now();
  r.change_seq := p_seq;
  perform private.write_expense(r, private.people_amounts(p_target.id, 'payers'),
    private.people_amounts(p_target.id, 'shares'));
end $$;

create function private.cmd_revise_expense(p_me uuid, p_op uuid, p jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare head public.expenses; seq bigint; reason text := private.txt(p, 'reason', 3, 300);
begin
  head := private.enter_expense(p_me, (p ->> 'expense_id')::uuid);
  if head.entry_kind not in ('expense', 'revision') or private.is_reversed(head.id) then
    perform private.fail('VERSION_CONFLICT');
  end if;
  if private.refunded(head.id) > 0 then
    perform private.fail('HAS_REFUNDS');
  end if;
  seq := private.next_seq(head.group_id);
  perform private.reverse_row(p_me, gen_random_uuid(), head, seq, reason);
  perform private.post_expense(p_me, p_op, head.group_id, seq, p, head);
  return '{}';
end $$;

-- Undoes an expense, or a refund that was entered by mistake.
create function private.cmd_reverse_expense(p_me uuid, p_op uuid, p jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare target public.expenses; reason text := private.txt(p, 'reason', 3, 300);
begin
  target := private.enter_expense(p_me, (p ->> 'expense_id')::uuid);
  if target.entry_kind = 'reversal' then
    perform private.fail('REVERSAL_IS_FINAL');
  end if;
  if private.is_reversed(target.id)
    or (target.entry_kind = 'refund' and private.is_reversed(target.target_id)) then
    perform private.fail('VERSION_CONFLICT');
  end if;
  if target.entry_kind <> 'refund' and private.refunded(target.id) > 0 then
    perform private.fail('HAS_REFUNDS');
  end if;
  perform private.reverse_row(p_me, p_op, target, private.next_seq(target.group_id), reason);
  return '{}';
end $$;

create function private.cmd_refund_expense(p_me uuid, p_op uuid, p jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare head public.expenses; r public.expenses; reason text := private.txt(p, 'reason', 3, 300);
begin
  head := private.enter_expense(p_me, (p ->> 'expense_id')::uuid);
  if head.entry_kind not in ('expense', 'revision') or private.is_reversed(head.id) then
    perform private.fail('VERSION_CONFLICT');
  end if;
  r := head;
  r.id := p_op;
  r.entry_kind := 'refund';
  r.sign := -1;
  r.target_id := head.id;
  r.total_minor := private.amount(p, 'amount');
  r.occurred_on := private.today();
  r.reason := reason;
  r.created_by := p_me;
  r.created_at := now();
  if r.total_minor > head.total_minor - private.refunded(head.id) then
    perform private.fail('OVER_REFUND', (head.total_minor - private.refunded(head.id))::text);
  end if;
  r.change_seq := private.next_seq(head.group_id);
  perform private.write_expense(r,
    private.allocate(r.total_minor, private.people_amounts(head.id, 'payers')),
    private.allocate(r.total_minor, private.people_amounts(head.id, 'shares')));
  return '{}';
end $$;

-- Payments and personal debts ---------------------------------------------------------------

create function private.write_settlement(p_me uuid, p_id uuid, p_group uuid, p_debt uuid,
  p_payer uuid, p_payee uuid, p_owed bigint, p_seq bigint, p jsonb) returns void
language plpgsql set search_path = '' as $$
declare amount bigint := private.amount(p, 'amount');
begin
  if p_me not in (p_payer, p_payee) then
    perform private.fail('ROLE_INSUFFICIENT');
  end if;
  if amount > greatest(p_owed, 0) then
    perform private.fail('OVER_SETTLEMENT', greatest(p_owed, 0)::text);
  end if;
  insert into public.settlements (id, group_id, debt_id, payer_id, payee_id, amount_minor, method,
      reference, note, occurred_on, sign, created_by, change_seq)
    values (p_id, p_group, p_debt, p_payer, p_payee, amount, p ->> 'method',
      private.txt(p, 'reference', 0, 100), private.txt(p, 'note', 0, 500),
      private.day(p, 'occurred_on', 366, 0), 1, p_me, p_seq);
end $$;

create function private.lock_people(p_a uuid, p_b uuid) returns void
language sql set search_path = '' as $$
  select 1 from public.people where id in (p_a, p_b) order by id for update
$$;

create function private.cmd_record_settlement(p_me uuid, p_op uuid, p jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  gid uuid := (p ->> 'group_id')::uuid;
  payer uuid := (p ->> 'payer_id')::uuid;
  payee uuid := (p ->> 'payee_id')::uuid;
  owed bigint;
begin
  perform private.enter_group(p_me, gid);
  select b.owed into owed from private.balances(gid, payer) b where b.other = payee;
  perform private.write_settlement(p_me, p_op, gid, null, payer, payee, coalesce(owed, 0),
    private.next_seq(gid), p);
  return '{}';
end $$;

create function private.cmd_create_debt(p_me uuid, p_op uuid, p jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare lender uuid := (p ->> 'lender_id')::uuid; borrower uuid := (p ->> 'borrower_id')::uuid;
begin
  if p_me not in (lender, borrower) or lender = borrower then
    perform private.fail('VALIDATION', 'You must be one of two different people');
  end if;
  perform private.lock_people(lender, borrower);
  if not exists (select 1 from public.group_members a join public.group_members b using (group_id)
      join public.groups g on g.id = a.group_id
      where a.person_id = lender and b.person_id = borrower and a.status = 'active'
        and b.status = 'active' and g.status = 'active') then
    perform private.fail('NO_SHARED_GROUP');
  end if;
  insert into public.personal_debts (id, lender_id, borrower_id, principal_minor, kind,
      description, category, occurred_on, created_by)
    values (p_op, lender, borrower, private.amount(p, 'amount'), p ->> 'kind',
      private.txt(p, 'description', 1, 200), private.txt(p, 'category', 1, 30),
      private.day(p, 'occurred_on', 366, 1), p_me);
  return '{}';
end $$;

-- Locks both people of a debt. Anyone else gets the same answer as for a debt that does not exist.
create function private.enter_debt(p_me uuid, p_debt uuid) returns public.personal_debts
language plpgsql set search_path = '' as $$
declare d public.personal_debts;
begin
  select * into d from public.personal_debts
    where id = p_debt and p_me in (lender_id, borrower_id);
  if d.id is null then
    perform private.fail('NOT_MEMBER');
  end if;
  perform private.lock_people(d.lender_id, d.borrower_id);
  return d;
end $$;

create function private.cmd_record_repayment(p_me uuid, p_op uuid, p jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare d public.personal_debts;
begin
  d := private.enter_debt(p_me, (p ->> 'debt_id')::uuid);
  perform private.write_settlement(p_me, p_op, null, d.id, d.borrower_id, d.lender_id,
    private.debt_outstanding(d.id), 0, p);
  return '{}';
end $$;

create function private.cmd_cancel_debt(p_me uuid, p jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare d public.personal_debts;
begin
  d := private.enter_debt(p_me, (p ->> 'debt_id')::uuid);
  if d.created_by <> p_me then
    perform private.fail('ROLE_INSUFFICIENT');
  end if;
  if private.debt_outstanding(d.id) <> d.principal_minor then
    perform private.fail('HAS_REPAYMENTS');
  end if;
  insert into public.personal_debt_cancellations (debt_id, reason, created_by)
    values (d.id, private.txt(p, 'reason', 3, 300), p_me);
  return '{}';
end $$;

create function private.cmd_reverse_settlement(p_me uuid, p_op uuid, p jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare s public.settlements; my_role text;
begin
  select * into s from public.settlements where id = (p ->> 'settlement_id')::uuid;
  if s.group_id is not null then
    my_role := private.enter_group(p_me, s.group_id);
    if p_me not in (s.payer_id, s.payee_id) and my_role = 'member' then
      perform private.fail('ROLE_INSUFFICIENT');
    end if;
  else
    perform private.enter_debt(p_me, s.debt_id);
  end if;
  if s.sign = -1 then
    perform private.fail('REVERSAL_IS_FINAL');
  end if;
  if exists (select 1 from public.settlements where reverses_id = s.id) then
    perform private.fail('VERSION_CONFLICT');
  end if;
  insert into public.settlements (id, group_id, debt_id, payer_id, payee_id, amount_minor, method,
      occurred_on, sign, reverses_id, reason, created_by, change_seq)
    values (p_op, s.group_id, s.debt_id, s.payer_id, s.payee_id, s.amount_minor, s.method,
      private.today(), -1, s.id, private.txt(p, 'reason', 3, 300), p_me,
      coalesce(private.next_seq(s.group_id), 0));
  return '{}';
end $$;

-- Recurring bills ---------------------------------------------------------------------------

create function private.cmd_save_template(p_me uuid, p_op uuid, p jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  gid uuid := (p ->> 'group_id')::uuid;
  old public.recurring_templates;
  t public.recurring_templates;
  amount bigint := case when jsonb_typeof(p -> 'amount') = 'number' then private.amount(p, 'amount') end;
begin
  perform private.enter_group(p_me, gid, '{owner,admin}');
  if p ->> 'template_id' is not null then
    select * into old from public.recurring_templates
      where id = (p ->> 'template_id')::uuid and group_id = gid;
    perform private.check_version(p -> 'expected_version', old.version);
    if old.state = 'ended' then
      perform private.fail('VALIDATION', 'This bill has ended');
    end if;
  end if;
  -- Checks the split with the real amount, or with a sample when the amount is not known yet.
  if p ->> 'split_method' not in ('equal', 'percentage', 'shares')
    and (p ->> 'mode' = 'variable' or amount is null) then
    perform private.fail('VALIDATION', 'A variable bill cannot use fixed amounts');
  end if;
  perform private.compute_shares(coalesce(amount, 10000), p ->> 'split_method', p -> 'split_values');
  perform private.check_participants(gid,
    (p -> 'split_values') || jsonb_build_object(((p ->> 'payer_id')::uuid)::text, 1), null);

  t.id := coalesce(old.id, p_op);
  t.group_id := gid;
  t.name := private.txt(p, 'name', 1, 60);
  t.mode := p ->> 'mode';
  t.amount_minor := amount;
  t.payer_id := (p ->> 'payer_id')::uuid;
  t.category := private.txt(p, 'category', 1, 30);
  t.split_method := p ->> 'split_method';
  t.split_values := p -> 'split_values';
  t.day_of_month := (p ->> 'day_of_month')::integer;
  t.starts_on := case when old.id is null then private.day(p, 'starts_on', 31, 366) else old.starts_on end;
  t.ends_on := (p ->> 'ends_on')::date;
  t.generate_from := coalesce(old.generate_from, t.starts_on);
  t.state := coalesce(old.state, 'active');
  t.created_by := coalesce(old.created_by, p_me);
  t.created_at := coalesce(old.created_at, now());
  t.version := coalesce(old.version, 0) + 1;
  t.change_seq := private.next_seq(gid);
  if old.id is null then
    insert into public.recurring_templates select (t).*;
  else
    update public.recurring_templates set name = t.name, mode = t.mode,
      amount_minor = t.amount_minor, payer_id = t.payer_id, category = t.category,
      split_method = t.split_method, split_values = t.split_values,
      day_of_month = t.day_of_month, ends_on = t.ends_on, version = t.version,
      change_seq = t.change_seq where id = t.id;
  end if;
  return '{}';
end $$;

create function private.cmd_set_template_state(p_me uuid, p jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare t public.recurring_templates; seq bigint;
begin
  select * into t from public.recurring_templates where id = (p ->> 'template_id')::uuid;
  perform private.enter_group(p_me, t.group_id, '{owner,admin}');
  select * into t from public.recurring_templates where id = t.id;
  perform private.check_version(p -> 'expected_version', t.version);
  if t.state = 'ended' then
    perform private.fail('VALIDATION', 'This bill has ended');
  end if;
  seq := private.next_seq(t.group_id);
  update public.recurring_templates set state = p ->> 'state', version = version + 1,
    change_seq = seq, generate_from = case when t.state = 'paused' and p ->> 'state' = 'active'
      then greatest(private.today(), generate_from) else generate_from end
    where id = t.id;
  return '{}';
end $$;

-- Creates the expense of one due date.
create function private.post_occurrence(p_me uuid, p_expense uuid, t public.recurring_templates,
  p_due date, p_amount bigint, p_seq bigint) returns void
language plpgsql set search_path = '' as $$
declare previous public.expenses;
begin
  previous.occurred_on := p_due; -- Keeps an old due date valid.
  perform private.post_expense(p_me, p_expense, t.group_id, p_seq, jsonb_build_object(
    'total', p_amount, 'description', t.name, 'category', t.category, 'occurred_on', p_due,
    'split_method', t.split_method, 'split_values', t.split_values,
    'paid', jsonb_build_object(t.payer_id::text, p_amount)), previous);
end $$;

create function private.participants_active(t public.recurring_templates) returns boolean
language sql stable set search_path = '' as $$
  select not exists (select 1
    from (select jsonb_object_keys(t.split_values)::uuid as person union select t.payer_id) as used
    where not exists (select 1 from public.group_members m where m.group_id = t.group_id
      and m.person_id = used.person and m.status = 'active'))
$$;

-- Creates every bill that is due. Safe to repeat: one due date gives one occurrence.
create function private.cmd_generate_bills(p_me uuid, p jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  gid uuid := (p ->> 'group_id')::uuid;
  t public.recurring_templates; month date; due date; seq bigint; new_state text; expense uuid;
begin
  perform private.enter_group(p_me, gid);
  for t in select * from public.recurring_templates
    where group_id = gid and state = 'active' order by id
  loop
    month := date_trunc('month', t.generate_from)::date;
    while month <= private.today() loop
      due := month + least(t.day_of_month,
        extract(day from month + interval '1 month' - interval '1 day')::integer) - 1;
      if due >= t.generate_from and due <= private.today() and due <= coalesce(t.ends_on, due)
        and not exists (select 1 from public.recurring_occurrences
          where template_id = t.id and due_date = due) then
        seq := coalesce(seq, private.next_seq(gid));
        new_state := case when not private.participants_active(t) then 'needs_review'
          when t.mode = 'variable' then 'pending_amount' else 'posted' end;
        expense := null;
        if new_state = 'posted' then
          expense := gen_random_uuid();
          perform private.post_occurrence(t.created_by, expense, t, due, t.amount_minor, seq);
        end if;
        insert into public.recurring_occurrences
            (template_id, group_id, due_date, state, expense_id, change_seq)
          values (t.id, gid, due, new_state, expense, seq);
      end if;
      month := (month + interval '1 month')::date;
    end loop;
  end loop;
  return '{}';
end $$;

create function private.enter_occurrence(p_me uuid, p_occurrence uuid, p_roles text[])
returns public.recurring_occurrences language plpgsql set search_path = '' as $$
declare o public.recurring_occurrences;
begin
  select * into o from public.recurring_occurrences where id = p_occurrence;
  perform private.enter_group(p_me, o.group_id, p_roles);
  select * into o from public.recurring_occurrences where id = p_occurrence;
  if o.state not in ('pending_amount', 'needs_review') then
    perform private.fail('VERSION_CONFLICT');
  end if;
  return o;
end $$;

create function private.cmd_confirm_occurrence(p_me uuid, p_op uuid, p jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare o public.recurring_occurrences; t public.recurring_templates; seq bigint;
begin
  o := private.enter_occurrence(p_me, (p ->> 'occurrence_id')::uuid, null);
  select * into t from public.recurring_templates where id = o.template_id;
  seq := private.next_seq(o.group_id);
  perform private.post_occurrence(p_me, p_op, t, o.due_date, private.amount(p, 'amount'), seq);
  update public.recurring_occurrences set state = 'posted', expense_id = p_op, change_seq = seq
    where id = o.id;
  return '{}';
end $$;

create function private.cmd_skip_occurrence(p_me uuid, p jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare o public.recurring_occurrences; seq bigint;
begin
  o := private.enter_occurrence(p_me, (p ->> 'occurrence_id')::uuid, '{owner,admin}');
  perform private.txt(p, 'reason', 3, 300);
  seq := private.next_seq(o.group_id);
  update public.recurring_occurrences set state = 'skipped', change_seq = seq where id = o.id;
  return '{}';
end $$;

-- Comments and receipts ---------------------------------------------------------------------

create function private.cmd_add_comment(p_me uuid, p_op uuid, p jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare r public.expenses;
begin
  select * into r from public.expenses where id = (p ->> 'expense_root_id')::uuid and root_id = id;
  perform private.enter_group(p_me, r.group_id);
  insert into public.comments (id, group_id, expense_root_id, author_id, body, change_seq)
    values (p_op, r.group_id, r.id, p_me, private.txt(p, 'body', 1, 1000),
      private.next_seq(r.group_id));
  return '{}';
end $$;

create function private.cmd_delete_comment(p_me uuid, p jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare c public.comments; seq bigint;
begin
  select * into c from public.comments where id = (p ->> 'comment_id')::uuid;
  perform private.enter_group(p_me, c.group_id);
  if c.author_id <> p_me then
    perform private.fail('ROLE_INSUFFICIENT');
  end if;
  seq := private.next_seq(c.group_id);
  update public.comments set body = '', deleted_at = now(), change_seq = seq where id = c.id;
  return '{}';
end $$;

create function private.cmd_add_receipt(p_me uuid, p_op uuid, p jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare r public.expenses; size bigint := private.amount(p, 'size');
begin
  select * into r from public.expenses where id = (p ->> 'expense_root_id')::uuid and root_id = id;
  perform private.enter_group(p_me, r.group_id);
  if (select count(*) from public.attachments where expense_root_id = r.id and status = 'uploaded') >= 5
    or (select coalesce(sum(size_bytes), 0) from public.attachments
      where uploaded_by = p_me and status <> 'deleted') + size > 50 * 1024 * 1024
    or (select coalesce(sum(size_bytes), 0) from public.attachments
      where group_id = r.group_id and status <> 'deleted') + size > 100 * 1024 * 1024
    or (select coalesce(sum(size_bytes), 0) from public.attachments
      where status <> 'deleted') + size > 950 * 1024 * 1024 then
    perform private.fail('QUOTA_EXCEEDED');
  end if;
  insert into public.attachments
      (id, group_id, expense_root_id, mime, size_bytes, uploaded_by, change_seq)
    values (p_op, r.group_id, r.id, p ->> 'mime', size::integer, p_me, private.next_seq(r.group_id));
  return jsonb_build_object('path', r.group_id || '/' || p_op);
end $$;

-- A receipt counts only when the file really arrived, with the announced size and type.
create function private.cmd_confirm_receipt(p_me uuid, p jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare a public.attachments; seq bigint;
begin
  select * into a from public.attachments
    where id = (p ->> 'attachment_id')::uuid and uploaded_by = p_me and status = 'pending';
  perform private.enter_group(p_me, a.group_id);
  if not exists (select 1 from storage.objects where bucket_id = 'receipts'
      and name = a.group_id || '/' || a.id and (metadata ->> 'size')::bigint = a.size_bytes
      and metadata ->> 'mimetype' = a.mime) then
    perform private.fail('VALIDATION', 'The file did not arrive correctly');
  end if;
  seq := private.next_seq(a.group_id);
  update public.attachments set status = 'uploaded', change_seq = seq where id = a.id;
  return '{}';
end $$;

create function private.cmd_delete_receipt(p_me uuid, p jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare a public.attachments; my_role text; uploader_role text; seq bigint;
begin
  select * into a from public.attachments where id = (p ->> 'attachment_id')::uuid;
  my_role := private.enter_group(p_me, a.group_id);
  select role into uploader_role from public.group_members
    where group_id = a.group_id and person_id = a.uploaded_by and status = 'active';
  if a.uploaded_by <> p_me and my_role <> 'owner'
    and not (my_role = 'admin' and coalesce(uploader_role, 'member') = 'member') then
    perform private.fail('ROLE_INSUFFICIENT');
  end if;
  seq := private.next_seq(a.group_id);
  update public.attachments set status = 'deleted', change_seq = seq where id = a.id;
  return '{}';
end $$;

-- Account deletion --------------------------------------------------------------------------

-- The ledger rows stay, because other people's balances depend on them, but the name, the email
-- address and the sign-in are deleted.
create function private.cmd_delete_account(p_me uuid, p jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare gid uuid; account uuid; seq bigint;
begin
  perform private.require_fresh_sign_in();
  for gid in select group_id from public.group_members
    where person_id = p_me and status in ('active', 'pending_approval') order by group_id
  loop
    perform 1 from public.groups where id = gid for update;
    if exists (select 1 from private.balances(gid, p_me)) or exists (
      select 1 from public.group_members mine join public.group_members other using (group_id)
      where group_id = gid and mine.person_id = p_me and mine.role = 'owner'
        and mine.status = 'active' and other.person_id <> p_me and other.status = 'active') then
      perform private.fail('ACCOUNT_DELETE_BLOCKED', gid::text);
    end if;
  end loop;
  -- Locks the person, so that no new personal debt can start during the check.
  select user_id into account from public.people where id = p_me for update;
  if exists (select 1 from public.group_members m where person_id = p_me and status = 'removed'
      and exists (select 1 from private.balances(m.group_id, p_me)))
    or exists (select 1 from public.personal_debts where p_me in (lender_id, borrower_id)
      and private.debt_outstanding(id) <> 0) then
    perform private.fail('ACCOUNT_DELETE_BLOCKED');
  end if;

  for gid in select group_id from public.group_members
    where person_id = p_me and status in ('active', 'pending_approval') order by group_id
  loop
    seq := private.next_seq(gid);
    update public.groups set status = 'archived' where id = gid and exists (
      select 1 from public.group_members where group_id = gid and person_id = p_me and role = 'owner');
    update public.group_members set status = 'left', role = 'member', ended_at = now(),
      version = version + 1, change_seq = seq where group_id = gid and person_id = p_me;
  end loop;
  delete from public.final_statements where person_id = p_me;
  update public.people set display_name = 'Former member', user_id = null, deleted_at = now()
    where id = p_me;
  delete from auth.users where id = account;
  return '{}';
end $$;

-- The entry point ---------------------------------------------------------------------------

create function private.run_command(p_me uuid, p_op uuid, p_type text, p jsonb) returns jsonb
language plpgsql set search_path = '' as $$
begin
  case p_type
    when 'update_profile' then return private.cmd_update_profile(p_me, p);
    when 'create_group' then return private.cmd_create_group(p_me, p_op, p);
    when 'update_group' then return private.cmd_update_group(p_me, p);
    when 'set_group_archived' then return private.cmd_set_group_archived(p_me, p);
    when 'create_invitation' then return private.cmd_create_invitation(p_me, p_op, p);
    when 'revoke_invitation' then return private.cmd_revoke_invitation(p_me, p);
    when 'redeem_invitation' then return private.cmd_redeem_invitation(p_me, p);
    when 'decide_join' then return private.cmd_decide_join(p_me, p);
    when 'change_role' then return private.cmd_change_role(p_me, p);
    when 'remove_member' then return private.cmd_remove_member(p_me, p);
    when 'leave_group' then return private.cmd_leave_group(p_me, p);
    when 'transfer_ownership' then return private.cmd_transfer_ownership(p_me, p);
    when 'create_expense' then return private.cmd_create_expense(p_me, p_op, p);
    when 'revise_expense' then return private.cmd_revise_expense(p_me, p_op, p);
    when 'reverse_expense' then return private.cmd_reverse_expense(p_me, p_op, p);
    when 'refund_expense' then return private.cmd_refund_expense(p_me, p_op, p);
    when 'record_settlement' then return private.cmd_record_settlement(p_me, p_op, p);
    when 'reverse_settlement' then return private.cmd_reverse_settlement(p_me, p_op, p);
    when 'create_debt' then return private.cmd_create_debt(p_me, p_op, p);
    when 'record_repayment' then return private.cmd_record_repayment(p_me, p_op, p);
    when 'cancel_debt' then return private.cmd_cancel_debt(p_me, p);
    when 'save_template' then return private.cmd_save_template(p_me, p_op, p);
    when 'set_template_state' then return private.cmd_set_template_state(p_me, p);
    when 'generate_bills' then return private.cmd_generate_bills(p_me, p);
    when 'confirm_occurrence' then return private.cmd_confirm_occurrence(p_me, p_op, p);
    when 'skip_occurrence' then return private.cmd_skip_occurrence(p_me, p);
    when 'add_comment' then return private.cmd_add_comment(p_me, p_op, p);
    when 'delete_comment' then return private.cmd_delete_comment(p_me, p);
    when 'add_receipt' then return private.cmd_add_receipt(p_me, p_op, p);
    when 'confirm_receipt' then return private.cmd_confirm_receipt(p_me, p);
    when 'delete_receipt' then return private.cmd_delete_receipt(p_me, p);
    when 'delete_account' then return private.cmd_delete_account(p_me, p);
    else perform private.fail('VALIDATION', 'Unknown command');
  end case;
  return null;
end $$;

-- `p_op_id` is made on the device and reused for every retry, so a command runs at most once.
create function public.execute_command(p_op_id uuid, p_type text, p_payload jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := private.me();
  hash bytea := sha256(convert_to(p_type || p_payload::text, 'UTF8'));
  previous private.idempotency_keys;
  answer jsonb;
begin
  if me is null then
    perform private.fail('NO_ACCOUNT');
  end if;
  if p_op_id is null or p_payload is null or pg_column_size(p_payload) > 65536 then
    perform private.fail('VALIDATION', 'The request is not valid');
  end if;

  -- A second request with the same ID waits here until the first one has finished.
  insert into private.idempotency_keys (person_id, op_id, request_hash) values (me, p_op_id, hash)
    on conflict do nothing;
  if not found then
    select * into previous from private.idempotency_keys where person_id = me and op_id = p_op_id;
    if previous.request_hash <> hash then
      perform private.fail('IDEMPOTENCY_CONFLICT');
    end if;
    return previous.result;
  end if;

  begin
    answer := private.run_command(me, p_op_id, p_type, p_payload);
  exception when data_exception or integrity_constraint_violation then
    perform private.fail('VALIDATION', sqlerrm);
  end;

  update private.idempotency_keys set result = answer where person_id = me and op_id = p_op_id;
  delete from private.idempotency_keys where person_id = me and created_at < now() - interval '30 days';
  if p_type <> 'generate_bills' then
    insert into public.audit_events (group_id, actor_id, action, entity_id, reason) values (
      (select id from public.groups where id = case when p_type = 'create_group' then p_op_id
        else coalesce(p_payload ->> 'group_id', answer ->> 'group_id')::uuid end),
      me, p_type, coalesce(p_payload ->> 'person_id', p_payload ->> 'expense_id',
        p_payload ->> 'settlement_id', p_payload ->> 'template_id', p_op_id::text)::uuid,
      left(p_payload ->> 'reason', 300));
  end if;
  return answer;
end $$;

-- Creates the account after the person has read the privacy notice. Safe to repeat.
create function public.accept_terms(p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare person uuid;
begin
  if auth.uid() is null or not exists (select 1 from auth.users where id = auth.uid()) then
    perform private.fail('NO_ACCOUNT');
  end if;
  insert into public.people (user_id, display_name)
    values (auth.uid(), private.txt(jsonb_build_object('name', p_name), 'name', 1, 60))
    on conflict (user_id) do nothing;
  select id into person from public.people where user_id = auth.uid();
  return person;
end $$;

create function public.preview_invitation(p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := private.me(); invitation public.group_invitations;
begin
  if me is null then
    perform private.fail('NO_ACCOUNT');
  end if;
  perform private.hit_rate_limit(me, 'use_invitation', 20, '1 hour');
  invitation := private.find_invitation(jsonb_build_object('code', p_code));
  return (select jsonb_build_object('group_name', g.name, 'members',
      (select count(*) from public.group_members where group_id = g.id and status = 'active'))
    from public.groups g where g.id = invitation.group_id);
end $$;

create function public.app_health() returns boolean
language sql stable set search_path = '' as $$ select true $$;

grant execute on function public.execute_command(uuid, text, jsonb), public.accept_terms(text),
  public.preview_invitation(text) to authenticated;
grant execute on function public.app_health() to anon, authenticated;
