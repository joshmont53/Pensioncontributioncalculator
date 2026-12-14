-- FAT-107: other assets (business, car, art and collectables, something else), Premium Bonds and asset sales.
-- Run against DEV only: pnpm db:test. One transaction, rolled back at the end. Failed assertions raise and abort.
-- The cross-table rules are deferred to commit, so each check runs `set constraints all immediate` inside a sub-block.

begin;

insert into auth.users (id, email, aud, role)
values ('00000000-0000-4000-a000-0000000001a1', 'other-test-a@example.invalid', 'authenticated', 'authenticated'),
       ('00000000-0000-4000-a000-0000000001a2', 'other-test-b@example.invalid', 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000001a1","role":"authenticated"}', true);

insert into public.clients (id, name) values ('92000000-0000-4000-a000-0000000001a1', 'Household one');
insert into public.people (id, client_id, first_name, is_client, date_of_birth, sex) values
  ('93000000-0000-4000-a000-0000000001a1', '92000000-0000-4000-a000-0000000001a1', 'Ann', true, '1970-06-15', 'female'),
  ('93000000-0000-4000-a000-0000000001a3', '92000000-0000-4000-a000-0000000001a1', 'Bob', true, '1968-01-01', 'male');

do $$
declare
  c     public.cases;
  c2    public.cases;
  base  uuid;
  s2    public.scenarios;
  ann   constant uuid := '93000000-0000-4000-a000-0000000001a1';
  bob   constant uuid := '93000000-0000-4000-a000-0000000001a3';
  biz   public.assets;
  car   public.assets;
  art   public.assets;
  pb    public.assets;
  asset jsonb;
  owners jsonb;
  joint jsonb;
begin
  if (select count(*) from public.asset_types where (code, category) in (('business', 'business'), ('car', 'tangible'), ('art', 'tangible'), ('other_asset', 'other'))) <> 4 then
    raise exception 'FAIL: the new asset types are missing';
  end if;
  if (select default_growth_key from public.asset_types where code = 'business') is distinct from 'economic.businessGrowth'
     or (select default_growth_key from public.asset_types where code = 'car') is not null then
    raise exception 'FAIL: growth settings of the new types';
  end if;

  c := public.create_case('92000000-0000-4000-a000-0000000001a1', 'Model 2026', '2026-12-01', 2026::smallint);
  select id into base from public.scenarios where case_id = c.id and is_base;
  asset := jsonb_build_object('case_id', c.id, 'client_id', c.client_id, 'value_as_at', '2026-11-01');
  owners := jsonb_build_array(jsonb_build_object('person_id', ann, 'share', 1));
  joint := jsonb_build_array(jsonb_build_object('person_id', ann, 'share', 0.5), jsonb_build_object('person_id', bob, 'share', 0.5));

  -- a business with business relief, projected at the business growth setting (no rate of its own)
  biz := public.save_other_asset(null, asset || jsonb_build_object('asset_type', 'business', 'name', 'Smith Joinery Ltd shares', 'current_value', 120000), owners,
    jsonb_build_object('project_value', true, 'base_cost', 1000, 'business_relief', true));
  set constraints all immediate;
  set constraints all deferred;
  if row(biz.category, biz.asset_type, biz.growth_rate) is distinct from row('business'::text, 'business'::text, null::numeric) then
    raise exception 'FAIL: business not saved';
  end if;
  if (select row(category, project_value, base_cost, is_wasting, business_relief) from public.other_asset_details where asset_id = biz.id)
     is distinct from row('business'::text, true, 1000::numeric(14,2), false, true) then
    raise exception 'FAIL: business details not saved';
  end if;

  -- a car held at value, jointly; then replaced as projected at -10% a year
  car := public.save_other_asset(null, asset || jsonb_build_object('asset_type', 'car', 'name', 'Classic car', 'current_value', 18000), joint, '{}'::jsonb);
  set constraints all immediate;
  set constraints all deferred;
  if (select row(project_value, base_cost, is_wasting, business_relief) from public.other_asset_details where asset_id = car.id)
     is distinct from row(false, null::numeric(14,2), false, false) then
    raise exception 'FAIL: car defaults';
  end if;
  car := public.save_other_asset(car.id, asset || jsonb_build_object('asset_type', 'car', 'name', 'Classic car', 'current_value', 18000, 'growth_rate', -0.1), joint,
    jsonb_build_object('project_value', true));
  set constraints all immediate;
  set constraints all deferred;
  if car.growth_rate <> -0.1 or not (select project_value from public.other_asset_details where asset_id = car.id) then raise exception 'FAIL: car replace'; end if;

  -- art as a wasting asset
  art := public.save_other_asset(null, asset || jsonb_build_object('asset_type', 'art', 'name', 'Paintings', 'current_value', 12000), owners, jsonb_build_object('is_wasting', true));
  set constraints all immediate;
  set constraints all deferred;

  -- the rules
  begin
    set constraints all deferred;
    perform public.save_other_asset(null, asset || jsonb_build_object('asset_type', 'car', 'name', 'X', 'current_value', 1), owners, jsonb_build_object('project_value', true));
    set constraints all immediate;
    raise exception 'FAIL: a projected car with no growth rate';
  exception when check_violation then
    if sqlerrm not like '%other_asset_details_growth%' then raise; end if;
  end;
  begin
    set constraints all deferred;
    perform public.save_other_asset(null, asset || jsonb_build_object('asset_type', 'car', 'name', 'X', 'current_value', 1), owners, jsonb_build_object('is_wasting', true));
    set constraints all immediate;
    raise exception 'FAIL: a wasting car';
  exception when check_violation then
    if sqlerrm not like '%other_asset_details_wasting%' then raise; end if;
  end;
  begin
    set constraints all deferred;
    perform public.save_other_asset(null, asset || jsonb_build_object('asset_type', 'art', 'name', 'X', 'current_value', 1), owners, jsonb_build_object('business_relief', true));
    set constraints all immediate;
    raise exception 'FAIL: business relief on art';
  exception when check_violation then
    if sqlerrm not like '%other_asset_details_business_relief%' then raise; end if;
  end;
  begin
    set constraints all deferred;
    update public.assets set annual_charge = 0.01 where id = art.id;
    set constraints all immediate;
    raise exception 'FAIL: a charge on art';
  exception when check_violation then
    if sqlerrm not like '%other_asset_details_no_charge%' then raise; end if;
  end;
  begin
    set constraints all deferred;
    delete from public.other_asset_details where asset_id = art.id;
    set constraints all immediate;
    raise exception 'FAIL: an asset without its details';
  exception when check_violation then
    if sqlerrm not like '%other_asset_details_required%' then raise; end if;
  end;
  begin
    set constraints all deferred;
    perform public.save_other_asset(null, asset || jsonb_build_object('asset_type', 'cash_account', 'name', 'X', 'current_value', 1), owners, '{}'::jsonb);
    raise exception 'FAIL: a cash account saved as an other asset';
  exception when check_violation then null;
  end;
  set constraints all deferred;
  begin update public.other_asset_details set base_cost = -1 where asset_id = biz.id; raise exception 'FAIL: negative base cost';
  exception when check_violation then null; end;

  -- Premium Bonds: a flag on a cash account, in one name, not also a cash ISA
  pb := public.save_cash_account(null, asset || jsonb_build_object('name', 'Premium Bonds', 'current_value', 30000), owners,
    jsonb_build_object('is_premium_bonds', true, 'interest_rate', 0.036));
  set constraints all immediate;
  set constraints all deferred;
  if not (select is_premium_bonds from public.cash_details where asset_id = pb.id) then raise exception 'FAIL: Premium Bonds flag not saved'; end if;
  begin
    set constraints all deferred;
    perform public.save_cash_account(null, asset || jsonb_build_object('name', 'X', 'current_value', 1), joint, jsonb_build_object('is_premium_bonds', true));
    set constraints all immediate;
    raise exception 'FAIL: joint Premium Bonds';
  exception when check_violation then
    if sqlerrm not like '%asset_ownership_premium_bonds_one_owner%' then raise; end if;
  end;
  begin
    set constraints all deferred;
    update public.cash_details set is_cash_isa = true where asset_id = pb.id;
    raise exception 'FAIL: Premium Bonds and a cash ISA';
  exception when check_violation then null;
  end;

  -- a sale of the car in the base scenario, at a price with costs; one per asset per scenario
  insert into public.scenario_events (case_id, scenario_id, event_type, asset_id, trigger_kind, trigger_value, params)
  values (c.id, base, 'asset_sale', car.id, 'tax_year', 2030, '{"price": 15000, "saleCostsRate": 0.05}');
  set constraints all immediate;
  set constraints all deferred;
  begin
    insert into public.scenario_events (case_id, scenario_id, event_type, asset_id, trigger_kind, trigger_value, params)
    values (c.id, base, 'asset_sale', car.id, 'tax_year', 2031, '{}');
    raise exception 'FAIL: two sales of one asset in a scenario';
  exception when unique_violation then
    if sqlerrm not like '%scenario_events_one_asset_sale%' then raise; end if;
  end;
  begin
    insert into public.scenario_events (case_id, scenario_id, event_type, asset_id, trigger_kind, trigger_value, params)
    values (c.id, base, 'asset_sale', art.id, 'tax_year', 2030, '{"saleCostsRate": 2}');
    raise exception 'FAIL: sale costs over 100 percent';
  exception when check_violation then null;
  end;
  begin
    insert into public.scenario_events (case_id, scenario_id, event_type, asset_id, trigger_kind, trigger_value, params)
    values (c.id, base, 'asset_sale', art.id, 'age', 65, '{}');
    raise exception 'FAIL: a sale not in a tax year';
  exception when check_violation then null;
  end;
  begin
    set constraints all deferred;
    insert into public.scenario_events (case_id, scenario_id, event_type, asset_id, trigger_kind, trigger_value, params)
    values (c.id, base, 'asset_sale', pb.id, 'tax_year', 2030, '{}');
    set constraints all immediate;
    raise exception 'FAIL: a sale of a cash account';
  exception when check_violation then
    if sqlerrm not like '%scenario_events_asset_sale_kind%' then raise; end if;
  end;
  set constraints all deferred;

  -- saving the car again keeps its sale
  car := public.save_other_asset(car.id, asset || jsonb_build_object('asset_type', 'car', 'name', 'Classic car', 'current_value', 17000, 'growth_rate', -0.1), joint,
    jsonb_build_object('project_value', true));
  set constraints all immediate;
  set constraints all deferred;
  if (select count(*) from public.scenario_events where asset_id = car.id and event_type = 'asset_sale') <> 1 then raise exception 'FAIL: saving the asset lost its sale'; end if;

  -- duplicate_scenario copies the sale
  s2 := public.duplicate_scenario(base, 'Copy');
  set constraints all immediate;
  set constraints all deferred;
  if (select count(*) from public.scenario_events where scenario_id = s2.id and asset_id = car.id and event_type = 'asset_sale') <> 1 then
    raise exception 'FAIL: duplicate_scenario didn''t copy the sale';
  end if;

  -- clone_case copies the assets, their details, the Premium Bonds flag and the sales
  c2 := public.clone_case(c.id, 'Model 2027', '2027-11-15', 2027::smallint);
  set constraints all immediate;
  set constraints all deferred;
  if (select count(*) from public.other_asset_details where case_id = c2.id) <> 3 then raise exception 'FAIL: details not copied by clone_case'; end if;
  if (select row(a.current_value, a.growth_rate, d.project_value, d.business_relief, d.base_cost)
      from public.assets a join public.other_asset_details d on d.asset_id = a.id where a.case_id = c2.id and a.asset_type = 'business')
     is distinct from row(120000::numeric(14,2), null::numeric, true, true, 1000::numeric(14,2)) then
    raise exception 'FAIL: business not copied correctly';
  end if;
  if not (select d.is_premium_bonds from public.assets a join public.cash_details d on d.asset_id = a.id where a.case_id = c2.id) then
    raise exception 'FAIL: Premium Bonds flag not copied';
  end if;
  if (select count(*) from public.scenario_events e join public.assets a on a.id = e.asset_id
      where e.case_id = c2.id and e.event_type = 'asset_sale' and a.case_id = c2.id and a.asset_type = 'car') <> 2 then
    raise exception 'FAIL: sales not copied by clone_case (one per scenario)';
  end if;

  -- deleting an asset removes its owners, details and sales
  delete from public.assets where id = car.id;
  set constraints all immediate;
  set constraints all deferred;
  if exists (select 1 from public.other_asset_details where asset_id = car.id) or exists (select 1 from public.scenario_events where asset_id = car.id) then
    raise exception 'FAIL: details or sales left behind';
  end if;
end;
$$;

-- User B sees nothing and can't change A's
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000001a2","role":"authenticated"}', true);
do $$
begin
  if (select count(*) from public.other_asset_details) <> 0 then raise exception 'FAIL: B sees A''s details'; end if;
  update public.other_asset_details set base_cost = 1;
  delete from public.other_asset_details;
end;
$$;

-- Signed out: no access
reset role;
set local role anon;
do $$
begin
  perform 1 from public.other_asset_details;
  raise exception 'FAIL: anon can read other asset details';
exception when insufficient_privilege then null;
end;
$$;

-- Back as A: B changed nothing
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000001a1","role":"authenticated"}', true);
do $$
begin
  if (select count(*) from public.other_asset_details where base_cost = 1) <> 0 or (select count(*) from public.other_asset_details) <> 5 then
    raise exception 'FAIL: B changed or deleted A''s details';
  end if;
end;
$$;

reset role;
select 'other assets tests: ALL PASSED' as result;

rollback;
