-- FAT-145: uprating rules. An override can now say how a £ figure RISES from
-- a tax year (frozen, CPI, RPI, earnings, triple lock, or a fixed % a year)
-- instead of setting its value. Rules live in assumption_overrides with
-- uprate_by set; for 'fixed', value is the yearly rate (0.03 = 3%), for the
-- others value is 0. Which keys may have a rule (£ figures only) is checked by
-- the app against the config registry.
--
-- A value override and a rule can cover the same year at one level (the value
-- wins); two values, or two rules, cannot.

alter table public.assumption_overrides
  add column uprate_by text,
  add constraint assumption_overrides_uprate_by check (uprate_by in ('none', 'cpi', 'rpi', 'earnings', 'tripleLock', 'fixed')),
  add constraint assumption_overrides_rule_value check (uprate_by is null or uprate_by = 'fixed' or value = 0);
comment on column public.assumption_overrides.uprate_by is
  'null = a value override. Otherwise an uprating rule: none (frozen), cpi, rpi, earnings, tripleLock, fixed (value = rate a year).';

alter table public.assumption_overrides drop constraint assumption_overrides_no_overlap;
alter table public.assumption_overrides add constraint assumption_overrides_no_overlap exclude using gist (
  owner_id with =,
  scope with =,
  (coalesce(case_id, '00000000-0000-0000-0000-000000000000'::uuid)) with =,
  (coalesce(scenario_id, '00000000-0000-0000-0000-000000000000'::uuid)) with =,
  key with =,
  ((uprate_by is not null)) with =,
  (int4range(coalesce(from_tax_year, 2000), coalesce(to_tax_year, 2100), '[]')) with &&
);

-- ---------------------------------------------------------------------------
-- set / clear now work on one kind (values or rules) at a time.
-- ---------------------------------------------------------------------------
drop function public.set_assumption_override(text, uuid, uuid, text, smallint, smallint, numeric, text);
drop function public.clear_assumption_override(text, uuid, uuid, text, smallint, smallint);
drop function public._paint_assumption_override(text, uuid, uuid, text, smallint, smallint, boolean, numeric, text);

create function public._paint_assumption_override(
  p_scope        text,
  p_case_id      uuid,
  p_scenario_id  uuid,
  p_key          text,
  p_from         smallint,
  p_to           smallint,
  p_rules        boolean,  -- work on rules (true) or values (false)
  p_set          boolean,
  p_value        numeric,
  p_note         text,
  p_uprate_by    text
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  lo        int := coalesce(p_from, 2000);
  hi        int := coalesce(p_to, 2100);
  r         record;
  prev      record;
  have_prev boolean := false;
begin
  if lo > hi then
    raise exception using errcode = 'check_violation',
      message = 'new row violates constraint "assumption_overrides_years": the last year is before the first year';
  end if;
  if p_set and p_rules and p_uprate_by is null then
    raise exception using errcode = 'check_violation',
      message = 'new row violates constraint "assumption_overrides_uprate_by": a rule needs an uprating method';
  end if;

  -- 1. Cut the range out of this level's rows of this kind for the key.
  for r in
    select o.*, coalesce(o.from_tax_year, 2000) as rlo, coalesce(o.to_tax_year, 2100) as rhi
    from public.assumption_overrides o
    where o.scope = p_scope
      and o.case_id is not distinct from p_case_id
      and o.scenario_id is not distinct from p_scenario_id
      and o.key = p_key
      and (o.uprate_by is not null) = p_rules
      and coalesce(o.from_tax_year, 2000) <= hi
      and coalesce(o.to_tax_year, 2100) >= lo
    for update
  loop
    delete from public.assumption_overrides where id = r.id;
    if r.rlo < lo then
      insert into public.assumption_overrides (scope, case_id, scenario_id, key, from_tax_year, to_tax_year, value, note, uprate_by)
      values (r.scope, r.case_id, r.scenario_id, r.key, r.from_tax_year, (lo - 1)::smallint, r.value, r.note, r.uprate_by);
    end if;
    if r.rhi > hi then
      insert into public.assumption_overrides (scope, case_id, scenario_id, key, from_tax_year, to_tax_year, value, note, uprate_by)
      values (r.scope, r.case_id, r.scenario_id, r.key, (hi + 1)::smallint, r.to_tax_year, r.value, r.note, r.uprate_by);
    end if;
  end loop;

  if not p_set then
    return;
  end if;

  -- 2. The new value or rule.
  insert into public.assumption_overrides (scope, case_id, scenario_id, key, from_tax_year, to_tax_year, value, note, uprate_by)
  values (p_scope, p_case_id, p_scenario_id, p_key, p_from, p_to, p_value, nullif(btrim(p_note), ''), case when p_rules then p_uprate_by end);

  -- 3. Join touching rows with the same value, rule and note.
  for r in
    select o.*, coalesce(o.from_tax_year, 2000) as rlo, coalesce(o.to_tax_year, 2100) as rhi
    from public.assumption_overrides o
    where o.scope = p_scope
      and o.case_id is not distinct from p_case_id
      and o.scenario_id is not distinct from p_scenario_id
      and o.key = p_key
      and (o.uprate_by is not null) = p_rules
    order by coalesce(o.from_tax_year, 2000)
  loop
    -- (nested: prev's fields can't be read before it is first assigned)
    if have_prev then
      if prev.rhi + 1 = r.rlo and prev.value = r.value and prev.note is not distinct from r.note
         and prev.uprate_by is not distinct from r.uprate_by then
        delete from public.assumption_overrides where id = r.id;
        update public.assumption_overrides set to_tax_year = r.to_tax_year where id = prev.id;
        prev.rhi := r.rhi;
        prev.to_tax_year := r.to_tax_year;
        continue;
      end if;
    end if;
    prev := r;
    have_prev := true;
  end loop;
end;
$$;

-- p_uprate_by null = set a value; otherwise set an uprating rule (p_value = rate for 'fixed', else 0)
create function public.set_assumption_override(
  p_scope        text,
  p_case_id      uuid,
  p_scenario_id  uuid,
  p_key          text,
  p_from         smallint,
  p_to           smallint,
  p_value        numeric,
  p_note         text default null,
  p_uprate_by    text default null
)
returns void
language sql
security invoker
set search_path = ''
as $$
  select public._paint_assumption_override(p_scope, p_case_id, p_scenario_id, p_key, p_from, p_to, p_uprate_by is not null, true, p_value, p_note, p_uprate_by);
$$;

-- p_rules false = clear values; true = clear rules
create function public.clear_assumption_override(
  p_scope        text,
  p_case_id      uuid,
  p_scenario_id  uuid,
  p_key          text,
  p_from         smallint,
  p_to           smallint,
  p_rules        boolean default false
)
returns void
language sql
security invoker
set search_path = ''
as $$
  select public._paint_assumption_override(p_scope, p_case_id, p_scenario_id, p_key, p_from, p_to, p_rules, false, null, null, null);
$$;

comment on function public.set_assumption_override(text, uuid, uuid, text, smallint, smallint, numeric, text, text)
  is 'Sets a value (p_uprate_by null) or an uprating rule for a range of tax years at one level, replacing (splitting) that level''s existing overrides of the same kind for those years. Runs as the caller.';
comment on function public.clear_assumption_override(text, uuid, uuid, text, smallint, smallint, boolean)
  is 'Removes one level''s values (or rules, p_rules) for a range of tax years, splitting rows that run past it. Runs as the caller.';

revoke execute on function public._paint_assumption_override(text, uuid, uuid, text, smallint, smallint, boolean, boolean, numeric, text, text) from public, anon;
revoke execute on function public.set_assumption_override(text, uuid, uuid, text, smallint, smallint, numeric, text, text) from public, anon;
revoke execute on function public.clear_assumption_override(text, uuid, uuid, text, smallint, smallint, boolean) from public, anon;
grant execute on function public._paint_assumption_override(text, uuid, uuid, text, smallint, smallint, boolean, boolean, numeric, text, text) to authenticated;
grant execute on function public.set_assumption_override(text, uuid, uuid, text, smallint, smallint, numeric, text, text) to authenticated;
grant execute on function public.clear_assumption_override(text, uuid, uuid, text, smallint, smallint, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- clone_case and duplicate_scenario copy uprate_by too.
-- ---------------------------------------------------------------------------
create or replace function public.clone_case(
  p_source_case_id  uuid,
  p_name            text,
  p_valuation_date  date,
  p_start_tax_year  smallint
)
returns public.cases
language plpgsql
security invoker
set search_path = ''
as $$
declare
  src      public.cases;
  new_case public.cases;
begin
  select * into src from public.cases where id = p_source_case_id;
  if not found then
    raise exception using errcode = 'no_data_found', message = 'Case not found.';
  end if;

  -- 1. The case. Always starts as a draft, whatever the source's status.
  insert into public.cases (client_id, name, valuation_date, start_tax_year, status, cloned_from_case_id, notes)
  values (src.client_id, p_name, p_valuation_date, p_start_tax_year, 'draft', src.id, src.notes)
  returning * into new_case;

  -- 2. Scenarios: the current ones, plus the base scenario in any case, so the
  -- copy always has exactly one base.
  insert into public.scenarios (case_id, name, is_base, description, sort_order, cloned_from_scenario_id)
  select new_case.id, s.name, s.is_base, s.description, s.sort_order, s.id
  from public.scenarios s
  where s.case_id = src.id
    and (s.archived_at is null or s.is_base);

  -- 3. Per-person facts (FAT-48).
  insert into public.case_person_profiles (case_id, client_id, person_id, age_at_death)
  select new_case.id, p.client_id, p.person_id, p.age_at_death
  from public.case_person_profiles p
  where p.case_id = src.id;

  -- 4. Assumption overrides, values and uprating rules (FAT-49, FAT-145): the
  -- case's, and its copied scenarios' (found through cloned_from_scenario_id).
  insert into public.assumption_overrides (scope, case_id, scenario_id, key, from_tax_year, to_tax_year, value, note, uprate_by)
  select o.scope, new_case.id, ns.id, o.key, o.from_tax_year, o.to_tax_year, o.value, o.note, o.uprate_by
  from public.assumption_overrides o
  left join public.scenarios ns on ns.case_id = new_case.id and ns.cloned_from_scenario_id = o.scenario_id
  where o.case_id = src.id
    and (o.scope = 'case' or ns.id is not null);

  return new_case;
end;
$$;

create or replace function public.duplicate_scenario(p_source_scenario_id uuid, p_name text)
returns public.scenarios
language plpgsql
security invoker
set search_path = ''
as $$
declare
  src          public.scenarios;
  new_scenario public.scenarios;
begin
  select * into src from public.scenarios where id = p_source_scenario_id;
  if not found then
    raise exception using errcode = 'no_data_found', message = 'Scenario not found.';
  end if;

  insert into public.scenarios (case_id, name, is_base, description, sort_order, cloned_from_scenario_id)
  values (
    src.case_id, p_name, false, src.description,
    (select coalesce(max(sort_order), 0) + 1 from public.scenarios where case_id = src.case_id),
    src.id
  )
  returning * into new_scenario;

  -- Assumption overrides, values and uprating rules (FAT-49, FAT-145)
  insert into public.assumption_overrides (scope, case_id, scenario_id, key, from_tax_year, to_tax_year, value, note, uprate_by)
  select 'scenario', o.case_id, new_scenario.id, o.key, o.from_tax_year, o.to_tax_year, o.value, o.note, o.uprate_by
  from public.assumption_overrides o
  where o.scenario_id = src.id;

  return new_scenario;
end;
$$;
