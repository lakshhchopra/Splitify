-- The money rules. They must match src/domain/accounting exactly: a test compares the two.

create function private.fail(p_code text, p_detail text default null) returns void
language plpgsql set search_path = '' as $$
begin
  raise exception using message = p_code, detail = coalesce(p_detail, '');
end $$;

create function private.today() returns date
language sql stable set search_path = '' as $$
  select (now() at time zone 'Asia/Kolkata')::date
$$;

-- Largest-remainder allocation. `weights` maps a person ID to a non-negative whole number.
create function private.allocate(p_total bigint, p_weights jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  with weights as (
    select key::uuid as person, value::numeric as weight from jsonb_each_text(p_weights)
  ), parts as (
    select person,
      div(p_total * weight, sum(weight) over ()) as base,
      mod(p_total * weight, sum(weight) over ()) as remainder
    from weights
  ), ranked as (
    select person, base, row_number() over (order by remainder desc, person) as place,
      p_total - sum(base) over () as leftover
    from parts
  )
  select jsonb_object_agg(person::text, base + case when place <= leftover then 1 else 0 end)
  from ranked
$$;

create function private.sum_values(p_values jsonb) returns numeric
language sql immutable set search_path = '' as $$
  select coalesce(sum(value::numeric), 0) from jsonb_each_text(p_values)
$$;

-- Checks a map of person IDs to whole numbers.
create function private.check_values(p_values jsonb, p_minimum numeric) returns void
language plpgsql immutable set search_path = '' as $$
declare item record;
begin
  if p_values is null or jsonb_typeof(p_values) <> 'object' or p_values = '{}'::jsonb then
    perform private.fail('VALIDATION', 'At least one person is required');
  end if;
  for item in select key, value from jsonb_each(p_values) loop
    if item.key <> (item.key::uuid)::text or jsonb_typeof(item.value) <> 'number'
      or item.value::numeric <> trunc(item.value::numeric)
      or item.value::numeric < p_minimum or item.value::numeric > 10000000000 then
      perform private.fail('VALIDATION', 'A value in the split is not valid');
    end if;
  end loop;
end $$;

create function private.compute_shares(p_total bigint, p_method text, p_values jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare shares jsonb; item record;
begin
  perform private.check_values(p_values, case p_method
    when 'custom' then -10000000000 when 'equal' then 1 when 'shares' then 1 else 0 end);
  case p_method
    when 'equal' then
      if private.sum_values(p_values) <> (select count(*) from jsonb_each(p_values)) then
        perform private.fail('VALIDATION', 'Equal shares must all be 1');
      end if;
      return private.allocate(p_total, p_values);
    when 'exact' then
      if private.sum_values(p_values) <> p_total then
        perform private.fail('VALIDATION', 'The amounts must add up to the total');
      end if;
      return p_values;
    when 'percentage' then
      if private.sum_values(p_values) <> 10000 then
        perform private.fail('VALIDATION', 'The percentages must add up to 100');
      end if;
      return private.allocate(p_total, p_values);
    when 'shares' then
      if private.sum_values(p_values) > 10000 then
        perform private.fail('VALIDATION', 'There are too many shares');
      end if;
      return private.allocate(p_total, p_values);
    when 'custom' then
      if p_total < private.sum_values(p_values) then
        perform private.fail('VALIDATION', 'The adjustments are larger than the total');
      end if;
      select private.allocate((p_total - private.sum_values(p_values))::bigint,
        jsonb_object_agg(key, 1)) into shares from jsonb_each(p_values);
      for item in select key, value::numeric as adjustment from jsonb_each_text(p_values) loop
        if (shares ->> item.key)::numeric + item.adjustment < 0 then
          perform private.fail('VALIDATION', 'An adjustment makes a share negative');
        end if;
        shares := jsonb_set(shares, array[item.key],
          to_jsonb((shares ->> item.key)::numeric + item.adjustment));
      end loop;
      return shares;
    else
      perform private.fail('VALIDATION', 'Unknown split method');
  end case;
  return null;
end $$;

-- Direct attribution: each debtor owes the payers, in proportion to what each is still owed.
create function private.attribute(p_paid jsonb, p_shares jsonb)
returns table (debtor uuid, creditor uuid, amount bigint)
language plpgsql immutable set search_path = '' as $$
declare claims jsonb; debt record; part record;
begin
  select coalesce(jsonb_object_agg(person, net) filter (where net > 0), '{}'::jsonb) into claims
  from (select person, sum(value) as net from (
      select key as person, value::numeric as value from jsonb_each_text(p_paid)
      union all select key, -value::numeric from jsonb_each_text(p_shares)
    ) as movements group by person) as nets;
  for debt in
    select person::uuid as person, -sum(value) as owed from (
      select key as person, value::numeric as value from jsonb_each_text(p_paid)
      union all select key, -value::numeric from jsonb_each_text(p_shares)
    ) as movements group by person having sum(value) < 0 order by person::uuid
  loop
    for part in
      select key, value::bigint as value
      from jsonb_each_text(private.allocate(debt.owed::bigint, claims)) order by key
    loop
      if part.value > 0 then
        debtor := debt.person; creditor := part.key::uuid; amount := part.value;
        return next;
        claims := jsonb_set(claims, array[part.key],
          to_jsonb((claims ->> part.key)::numeric - part.value));
      end if;
    end loop;
  end loop;
end $$;

-- What a person owes each other person in a group. Negative means they are owed.
create function private.balances(p_group uuid, p_person uuid)
returns table (other uuid, owed bigint)
language sql stable set search_path = '' as $$
  select other, sum(amount)::bigint from (
    select t.creditor_id as other, e.sign * t.amount_minor as amount
      from public.expense_transfers t join public.expenses e on e.id = t.expense_id
      where e.group_id = p_group and t.debtor_id = p_person
    union all
    select t.debtor_id, -e.sign * t.amount_minor
      from public.expense_transfers t join public.expenses e on e.id = t.expense_id
      where e.group_id = p_group and t.creditor_id = p_person
    union all
    select payee_id, -sign * amount_minor from public.settlements
      where group_id = p_group and payer_id = p_person
    union all
    select payer_id, sign * amount_minor from public.settlements
      where group_id = p_group and payee_id = p_person
  ) as movements group by other having sum(amount) <> 0
$$;

create function private.debt_outstanding(p_debt uuid) returns bigint
language sql stable set search_path = '' as $$
  select case when exists (select 1 from public.personal_debt_cancellations where debt_id = p_debt)
    then 0 else d.principal_minor - coalesce((select sum(s.sign * s.amount_minor)
      from public.settlements s where s.debt_id = d.id), 0) end::bigint
  from public.personal_debts d where d.id = p_debt
$$;
