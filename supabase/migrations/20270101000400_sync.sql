-- Reading. These functions run with the caller's own rights, so row-level security applies.

-- Invitations sent to the caller's email address, and groups that still have to let them in.
-- The caller is not a member yet, so this needs the owner's rights.
create function private.my_invitations() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(item), '[]') from (
    select jsonb_build_object('id', i.id, 'group_name', g.name, 'status', 'invited') as item
      from public.group_invitations i join public.groups g on g.id = i.group_id
      where i.email_hash = private.my_email_hash() and g.status = 'active' and private.is_open(i)
        and not exists (select 1 from public.group_members m where m.group_id = g.id
          and m.person_id = private.me() and m.status in ('active', 'pending_approval'))
    union all
    select jsonb_build_object('id', g.id, 'group_name', g.name, 'status', 'waiting')
      from public.group_members m join public.groups g on g.id = m.group_id
      where m.person_id = private.me() and m.status = 'pending_approval'
  ) as items
$$;

create function private.min_version_code() returns integer
language sql stable security definer set search_path = '' as $$
  select min_version_code from private.app_config
$$;

-- Everything outside groups, and the change number of each group.
create function public.pull_overview() returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'me', private.me(),
    'min_version_code', private.min_version_code(),
    'groups', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'change_seq', change_seq)), '[]')
      from public.groups),
    'people', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', display_name)), '[]')
      from public.people),
    'invitations', private.my_invitations(),
    'sent_invitations', (select coalesce(jsonb_agg(jsonb_build_object('id', id,
        'group_id', group_id, 'created_at', created_at, 'expires_at', expires_at,
        'max_uses', max_uses, 'uses', uses)), '[]')
      from public.group_invitations
      where revoked_at is null and expires_at > now() and uses < max_uses),
    'debts', (select coalesce(jsonb_agg(to_jsonb(d) || jsonb_build_object('cancelled',
        exists (select 1 from public.personal_debt_cancellations c where c.debt_id = d.id))), '[]')
      from public.personal_debts d),
    'repayments', (select coalesce(jsonb_agg(to_jsonb(s)), '[]')
      from public.settlements s where s.debt_id is not null),
    'statements', (select coalesce(jsonb_agg(to_jsonb(f)), '[]') from public.final_statements f))
$$;

-- All rows of one group that changed after `p_after`. One statement, so one consistent snapshot.
create function public.pull_group(p_group uuid, p_after bigint) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'group', to_jsonb(g),
    'members', (select coalesce(jsonb_agg(to_jsonb(m)), '[]') from public.group_members m
      where m.group_id = g.id and m.change_seq > p_after),
    'expenses', (select coalesce(jsonb_agg(to_jsonb(e) || jsonb_build_object(
        'paid', (select jsonb_object_agg(person_id, amount_minor)
          from public.expense_payers where expense_id = e.id),
        'shares', (select jsonb_object_agg(person_id, amount_minor)
          from public.expense_shares where expense_id = e.id))), '[]')
      from public.expenses e where e.group_id = g.id and e.change_seq > p_after),
    'settlements', (select coalesce(jsonb_agg(to_jsonb(s)), '[]') from public.settlements s
      where s.group_id = g.id and s.change_seq > p_after),
    'comments', (select coalesce(jsonb_agg(to_jsonb(c)), '[]') from public.comments c
      where c.group_id = g.id and c.change_seq > p_after),
    'attachments', (select coalesce(jsonb_agg(to_jsonb(a)), '[]') from public.attachments a
      where a.group_id = g.id and a.change_seq > p_after),
    'templates', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.recurring_templates t
      where t.group_id = g.id and t.change_seq > p_after),
    'occurrences', (select coalesce(jsonb_agg(to_jsonb(o)), '[]') from public.recurring_occurrences o
      where o.group_id = g.id and o.change_seq > p_after))
  from public.groups g where g.id = p_group
$$;

grant execute on function private.my_invitations(), private.min_version_code() to authenticated;
grant execute on function public.pull_overview(), public.pull_group(uuid, bigint) to authenticated;

-- Live notices: they only say that something changed, and never what. The app then pulls.
create function private.notify(p_person uuid) returns void
language sql security definer set search_path = '' as $$
  select realtime.send('{}'::jsonb, 'changed', 'user:' || p_person, true)
$$;

create function private.notify_group() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.notify(person_id) from public.group_members
    where group_id = new.id and status = 'active';
  return null;
end $$;
create trigger notify_members after update of change_seq on public.groups
  for each row execute function private.notify_group();

create function private.notify_member() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.notify(new.person_id);
  return null;
end $$;
create trigger notify_person after insert or update on public.group_members
  for each row execute function private.notify_member();

create function private.notify_debt() returns trigger
language plpgsql security definer set search_path = '' as $$
declare debt uuid := coalesce(to_jsonb(new) ->> 'debt_id',
  case when tg_table_name = 'personal_debts' then to_jsonb(new) ->> 'id' end)::uuid;
begin
  perform private.notify(person) from public.personal_debts d,
    unnest(array[d.lender_id, d.borrower_id]) as person where d.id = debt;
  return null;
end $$;
create trigger notify_parties after insert on public.personal_debts
  for each row execute function private.notify_debt();
create trigger notify_parties after insert on public.personal_debt_cancellations
  for each row execute function private.notify_debt();
create trigger notify_parties after insert on public.settlements
  for each row execute function private.notify_debt();

create policy read_own_notices on realtime.messages for select to authenticated
  using (realtime.topic() = 'user:' || private.me());

-- Receipts: a private bucket. Files are stored as <group>/<attachment>.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('receipts', 'receipts', false, 5242880, '{image/jpeg,image/png,image/webp}');

create function private.can_use_receipt(p_path text, p_action text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.attachments a
    where a.group_id || '/' || a.id = p_path and private.is_member(a.group_id) and case p_action
      when 'upload' then a.status = 'pending' and a.uploaded_by = private.me()
      when 'delete' then a.status = 'deleted'
      -- Storage also needs read access to confirm an upload and to find a file to delete.
      else a.status = 'uploaded' or a.uploaded_by = private.me() or private.is_manager(a.group_id)
    end)
$$;
grant execute on function private.can_use_receipt(text, text) to authenticated;

create policy receipts_read on storage.objects for select to authenticated
  using (bucket_id = 'receipts' and private.can_use_receipt(name, 'read'));
create policy receipts_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'receipts' and private.can_use_receipt(name, 'upload'));
create policy receipts_delete on storage.objects for delete to authenticated
  using (bucket_id = 'receipts' and private.can_use_receipt(name, 'delete'));
