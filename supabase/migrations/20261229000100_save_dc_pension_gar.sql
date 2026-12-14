-- FAT-171 follow-up: 20261229000000 rebuilt save_dc_pension from its FAT-172 version, which dropped the guaranteed
-- annuity rate that 20261218000000_pension_transfers.sql added. This is that version, with risk_level (left out: 4).

create or replace function public.save_dc_pension(p_id uuid, p_asset jsonb, p_person_id uuid, p_details jsonb)
returns public.assets
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v    public.assets;
  d    public.dc_pension_details;
  saved public.assets;
begin
  v := jsonb_populate_record(null::public.assets, p_asset);
  d := jsonb_populate_record(null::public.dc_pension_details, p_details);

  if p_id is null then
    insert into public.assets (case_id, client_id, category, asset_type, name, current_value, value_as_at, growth_rate, annual_charge, risk_level, notes, scenario_id)
    values (v.case_id, v.client_id, 'pension', 'dc_pension', v.name, v.current_value, v.value_as_at, v.growth_rate, v.annual_charge, coalesce(v.risk_level, 4), v.notes, v.scenario_id)
    returning * into saved;
  else
    update public.assets set
      name = v.name, current_value = v.current_value, value_as_at = v.value_as_at, growth_rate = v.growth_rate,
      annual_charge = v.annual_charge, risk_level = coalesce(v.risk_level, 4), notes = v.notes, scenario_id = v.scenario_id
    where id = p_id and category = 'pension'
    returning * into saved;
    if not found then
      raise exception using errcode = 'no_data_found', message = 'Pension not found.';
    end if;
    delete from public.asset_ownership where asset_id = saved.id;
    delete from public.dc_pension_details where asset_id = saved.id;
  end if;

  insert into public.asset_ownership (asset_id, case_id, client_id, person_id, share)
  values (saved.id, saved.case_id, saved.client_id, p_person_id, 1);

  insert into public.dc_pension_details (asset_id, case_id, pension_type, crystallised_value, tfc_rate, protected_pension_age, has_guaranteed_annuity_rate)
  values (saved.id, saved.case_id, coalesce(d.pension_type, 'personal'), coalesce(d.crystallised_value, 0), d.tfc_rate, d.protected_pension_age, coalesce(d.has_guaranteed_annuity_rate, false));

  return saved;
end;
$$;
