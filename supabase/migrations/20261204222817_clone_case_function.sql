-- FAT-46: clone a case into a new, fully independent case (design:
-- docs/cashflow/data-model.md section 5). A new review ("Model 2027") starts
-- as a copy of the last one ("Model 2026"), which is then left untouched.
--
-- SECURITY INVOKER: runs as the caller, so RLS means only the caller's own
-- cases can be read and every copied row is owned by the caller.
--
-- ADDING A CASE-SCOPED TABLE IN A LATER PHASE: copy it here too. The guard
-- test (supabase/tests/clone_case.sql) fails for any table with a case_id or
-- scenario_id column that has no "insert into public.<table>" in this
-- function. New scenarios record the scenario they came from
-- (cloned_from_scenario_id), which is the old-id -> new-id map for scenario
-- rows; tables that refer to other case rows (e.g. contributions.asset_id)
-- will build the same kind of map for those ids.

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

  return new_case;
end;
$$;

comment on function public.clone_case(uuid, text, date, smallint)
  is 'Deep-copies a case (as a draft) and its current scenarios into a new case, atomically. Runs as the caller (RLS applies).';

revoke execute on function public.clone_case(uuid, text, date, smallint) from public, anon;
grant execute on function public.clone_case(uuid, text, date, smallint) to authenticated;
