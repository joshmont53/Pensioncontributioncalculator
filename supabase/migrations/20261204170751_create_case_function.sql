-- FAT-41: create a case and its Base scenario in one transaction, so a case
-- never exists without a Base scenario.
-- SECURITY INVOKER: runs as the calling user, so RLS and the owner-scoped
-- foreign keys apply exactly as for direct inserts.
create or replace function public.create_case(
  p_client_id          uuid,
  p_name               text,
  p_valuation_date     date,
  p_start_tax_year     smallint,
  p_notes              text default null,
  p_base_scenario_name text default 'Base'
)
returns public.cases
language plpgsql
security invoker
set search_path = ''
as $$
declare
  new_case public.cases;
begin
  insert into public.cases (client_id, name, valuation_date, start_tax_year, notes)
  values (p_client_id, p_name, p_valuation_date, p_start_tax_year, p_notes)
  returning * into new_case;

  insert into public.scenarios (case_id, name, is_base, sort_order)
  values (new_case.id, p_base_scenario_name, true, 0);

  return new_case;
end;
$$;

comment on function public.create_case(uuid, text, date, smallint, text, text)
  is 'Creates a case plus its Base scenario atomically. Runs as the caller (RLS applies).';

revoke execute on function public.create_case(uuid, text, date, smallint, text, text) from public, anon;
grant execute on function public.create_case(uuid, text, date, smallint, text, text) to authenticated;
