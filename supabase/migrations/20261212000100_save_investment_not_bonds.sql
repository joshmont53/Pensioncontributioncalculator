-- FAT-93: save_investment() no longer accepts a bond's id (a bond is saved with
-- save_bond()). Found by supabase/tests/investment_bonds.sql: given a bond's id it
-- overwrote the bond's asset row and owners. Otherwise unchanged from
-- 20261209000000_gia.sql.

create or replace function public.save_investment(p_id uuid, p_asset jsonb, p_owners jsonb, p_details jsonb)
returns public.assets
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v     public.assets;
  d     public.investment_details;
  saved public.assets;
begin
  v := jsonb_populate_record(null::public.assets, p_asset);
  d := jsonb_populate_record(null::public.investment_details, p_details);
  if p_owners is null or jsonb_typeof(p_owners) <> 'array' or jsonb_array_length(p_owners) = 0 then
    raise exception using errcode = 'check_violation',
      message = 'new row violates constraint "asset_ownership_total": an asset''s ownership shares must add up to 100 percent';
  end if;

  if p_id is null then
    insert into public.assets (case_id, client_id, category, asset_type, name, current_value, value_as_at, growth_rate, annual_charge, notes)
    values (v.case_id, v.client_id, 'investment', coalesce(d.wrapper, 'gia'), v.name, v.current_value, v.value_as_at, v.growth_rate, v.annual_charge, v.notes)
    returning * into saved;
  else
    update public.assets set
      name = v.name, current_value = v.current_value, value_as_at = v.value_as_at, growth_rate = v.growth_rate,
      annual_charge = v.annual_charge, notes = v.notes
    where id = p_id and category = 'investment' and asset_type not in ('onshore_bond', 'offshore_bond')
    returning * into saved;
    if not found then
      raise exception using errcode = 'no_data_found', message = 'Investment not found.';
    end if;
    delete from public.asset_ownership where asset_id = saved.id;
    -- the details are updated in place: deleting them would delete the investment's sales
    update public.investment_details set
      base_cost = d.base_cost, yield_rate = coalesce(d.yield_rate, 0), income_treatment = coalesce(d.income_treatment, 'reinvest')
    where asset_id = saved.id;
  end if;

  insert into public.asset_ownership (asset_id, case_id, client_id, person_id, share)
  select saved.id, saved.case_id, saved.client_id, (o->>'person_id')::uuid, (o->>'share')::numeric
  from jsonb_array_elements(p_owners) o;

  if p_id is null then
    insert into public.investment_details (asset_id, case_id, wrapper, base_cost, yield_rate, income_treatment)
    values (saved.id, saved.case_id, coalesce(d.wrapper, 'gia'), d.base_cost, coalesce(d.yield_rate, 0), coalesce(d.income_treatment, 'reinvest'));
  end if;

  return saved;
end;
$$;
comment on function public.save_investment(uuid, jsonb, jsonb, jsonb)
  is 'Creates or replaces an investment, its owners and its details atomically (FAT-89). Runs as the caller (RLS applies).';
revoke execute on function public.save_investment(uuid, jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.save_investment(uuid, jsonb, jsonb, jsonb) to authenticated;
