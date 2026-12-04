-- FAT-47: scenario rules and functions.
--
--   scenarios_unique_name_per_case  scenario names are unique within a case (ignoring
--                                   case and surrounding spaces); archived ones don't count
--   scenarios_one_current_base      every case always has exactly one current (not
--                                   archived) base scenario. Stops archiving, deleting
--                                   or un-basing the base. Checked after each statement
--                                   on scenarios (so the API reports it straight away);
--                                   set_base_scenario defers it for its two-step switch.
--   cases_one_current_base          a new case must get its base scenario in the same
--                                   transaction (checked at commit: create_case and
--                                   clone_case insert the case first)
--   set_base_scenario(id)           moves the base flag in one transaction
--   duplicate_scenario(id, name)    copies a scenario and its decisions within its case
--
-- Reordering scenarios is deferred to Phase 7 (FAT-34); new scenarios go at the end.

-- ---------------------------------------------------------------------------
-- Unique names
-- ---------------------------------------------------------------------------
create unique index scenarios_unique_name_per_case
  on public.scenarios (case_id, lower(btrim(name)))
  where archived_at is null;

-- ---------------------------------------------------------------------------
-- Exactly one current base per case (deferred constraint triggers)
-- ---------------------------------------------------------------------------
create or replace function public.check_case_has_one_current_base()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  cid uuid;
begin
  if tg_table_name = 'cases' then
    cid := new.id;
  else
    cid := coalesce(new.case_id, old.case_id);
  end if;

  -- the case itself was deleted (cascade): nothing to check
  if not exists (select 1 from public.cases where id = cid) then
    return null;
  end if;

  if (select count(*) from public.scenarios where case_id = cid and is_base and archived_at is null) <> 1 then
    raise exception using
      errcode = 'check_violation',
      message = 'new row violates constraint "scenarios_one_current_base": a case must have exactly one current base scenario';
  end if;
  return null;
end;
$$;

create constraint trigger scenarios_one_current_base
  after insert or update or delete on public.scenarios
  deferrable initially immediate
  for each row execute function public.check_case_has_one_current_base();

-- a new case must get its base scenario in the same transaction (create_case, clone_case)
create constraint trigger cases_one_current_base
  after insert on public.cases
  deferrable initially deferred
  for each row execute function public.check_case_has_one_current_base();

revoke execute on function public.check_case_has_one_current_base() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- set_base_scenario
-- ---------------------------------------------------------------------------
create or replace function public.set_base_scenario(p_scenario_id uuid)
returns public.scenarios
language plpgsql
security invoker
set search_path = ''
as $$
declare
  target public.scenarios;
begin
  select * into target from public.scenarios where id = p_scenario_id for update;
  if not found then
    raise exception using errcode = 'no_data_found', message = 'Scenario not found.';
  end if;
  if target.archived_at is not null then
    raise exception using
      errcode = 'check_violation',
      message = 'new row violates constraint "scenarios_base_not_archived": restore the scenario before making it the base';
  end if;

  -- Check "exactly one current base" at commit, not between the two updates.
  set constraints public.scenarios_one_current_base deferred;
  -- Clear the old base first: the one-base-per-case unique index is checked per statement.
  update public.scenarios set is_base = false where case_id = target.case_id and is_base and id <> target.id;
  update public.scenarios set is_base = true where id = target.id returning * into target;
  return target;
end;
$$;

comment on function public.set_base_scenario(uuid)
  is 'Makes a scenario the base of its case (and the previous base an ordinary scenario), atomically. Runs as the caller.';

revoke execute on function public.set_base_scenario(uuid) from public, anon;
grant execute on function public.set_base_scenario(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- duplicate_scenario
-- ---------------------------------------------------------------------------
-- ADDING A SCENARIO-SCOPED TABLE IN A LATER PHASE (funding_strategies,
-- scenario_events, assumption_overrides ...): copy its rows from src.id to
-- new_scenario.id here, and in clone_case. The guard test in
-- supabase/tests/clone_case.sql checks both functions.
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

  return new_scenario;
end;
$$;

comment on function public.duplicate_scenario(uuid, text)
  is 'Copies a scenario (never as the base) and its decisions into the same case, at the end. Runs as the caller.';

revoke execute on function public.duplicate_scenario(uuid, text) from public, anon;
grant execute on function public.duplicate_scenario(uuid, text) to authenticated;
