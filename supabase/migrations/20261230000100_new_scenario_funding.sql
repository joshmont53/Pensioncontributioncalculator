-- FAT-113: a new scenario (made from scratch, not a copy) starts with the base scenario's shortfall funding choices
-- and custom order, as agreed: the order is per scenario, and a new one copies Base's. Only choices about the case's
-- own plans go across; a plan the base scenario created isn't the new scenario's. A duplicate (duplicate_scenario) or
-- a cloned case (clone_case) copies its own source instead, and the base scenario itself starts with none.

create or replace function public.copy_base_funding()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  base uuid;
begin
  if new.is_base or new.cloned_from_scenario_id is not null then
    return new;
  end if;
  select id into base from public.scenarios where case_id = new.case_id and is_base and id <> new.id;
  if base is null then
    return new;
  end if;
  insert into public.scenario_funding_plans (case_id, scenario_id, asset_id, excluded, put_back, keep_at_least)
  select f.case_id, new.id, f.asset_id, f.excluded, f.put_back, f.keep_at_least
  from public.scenario_funding_plans f
  join public.assets a on a.id = f.asset_id and a.scenario_id is null
  where f.scenario_id = base;
  insert into public.scenario_funding_order (case_id, scenario_id, position, asset_id, draw_limit)
  select f.case_id, new.id, (row_number() over (order by f.position) - 1)::smallint, f.asset_id, f.draw_limit
  from public.scenario_funding_order f
  join public.assets a on a.id = f.asset_id and a.scenario_id is null
  where f.scenario_id = base;
  return new;
end;
$$;
revoke execute on function public.copy_base_funding() from public, anon, authenticated;

create trigger scenarios_copy_base_funding
  after insert on public.scenarios
  for each row execute function public.copy_base_funding();
