-- FAT-89: general investment accounts (assets in category investment, with investment_details) and their sales
-- (scenario_events investment_sale). Run against DEV only: pnpm db:test
-- One transaction, rolled back at the end. Failed assertions raise and abort.
-- The cross-table rules are deferred to commit, so each check runs `set constraints all immediate`
-- inside a sub-block to see the error now.

begin;

insert into auth.users (id, email, aud, role)
values ('00000000-0000-4000-a000-0000000000d1', 'gia-test-a@example.invalid', 'authenticated', 'authenticated'),
       ('00000000-0000-4000-a000-0000000000d2', 'gia-test-b@example.invalid', 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000d1","role":"authenticated"}', true);

insert into public.clients (id, name) values
  ('94000000-0000-4000-a000-000000000001', 'Household one'),
  ('94000000-0000-4000-a000-000000000002', 'Household two');
insert into public.people (id, client_id, first_name, is_client, date_of_birth, sex) values
  ('95000000-0000-4000-a000-000000000001', '94000000-0000-4000-a000-000000000001', 'Ann', true, '1970-06-15', 'female'),
  ('95000000-0000-4000-a000-000000000003', '94000000-0000-4000-a000-000000000001', 'Bob', true, '1968-01-01', 'male'),
  ('95000000-0000-4000-a000-000000000002', '94000000-0000-4000-a000-000000000002', 'Zed', true, '1960-01-01', 'male');

do $$
declare
  c      public.cases;
  c2     public.cases;
  base   uuid;
  other  uuid;
  ann    constant uuid := '95000000-0000-4000-a000-000000000001';
  bob    constant uuid := '95000000-0000-4000-a000-000000000003';
  zed    constant uuid := '95000000-0000-4000-a000-000000000002';
  gia    public.assets;
  solo   public.assets;
  cash   public.assets;
  det    public.investment_details;
  asset  jsonb;
  sale   jsonb := '{"sell": "amount", "amount": 10000, "endTaxYear": null, "increase": "none", "increaseRate": null}';
  dup    public.scenarios;
begin
  if not exists (select 1 from public.asset_types where code = 'gia' and category = 'investment' and default_growth_key = 'economic.investmentReturn') then
    raise exception 'FAIL: gia asset type missing';
  end if;

  c := public.create_case('94000000-0000-4000-a000-000000000001', 'Model 2026', '2026-12-01', 2026::smallint);
  select id into base from public.scenarios where case_id = c.id and is_base;
  asset := jsonb_build_object('case_id', c.id, 'client_id', c.client_id, 'value_as_at', '2026-11-01');

  -- save_investment writes the asset, its owners and its details: a joint GIA 60/40 with its own growth and charge
  gia := public.save_investment(null, asset || jsonb_build_object('name', 'Joint GIA', 'current_value', 100000, 'growth_rate', 0.06, 'annual_charge', 0.0075),
    jsonb_build_array(jsonb_build_object('person_id', ann, 'share', 0.6), jsonb_build_object('person_id', bob, 'share', 0.4)),
    jsonb_build_object('base_cost', 70000, 'yield_rate', 0.02, 'income_treatment', 'distribute'));
  set constraints all immediate;
  set constraints all deferred;
  if gia.category <> 'investment' or gia.asset_type <> 'gia' or gia.growth_rate <> 0.06 or gia.annual_charge <> 0.0075 then
    raise exception 'FAIL: not saved as a GIA';
  end if;
  if (select array_agg(row(person_id, share)::text order by share desc) from public.asset_ownership where asset_id = gia.id)
     is distinct from array[row(ann, 0.6::numeric(7,6))::text, row(bob, 0.4::numeric(7,6))::text] then
    raise exception 'FAIL: owners not saved';
  end if;
  select * into det from public.investment_details where asset_id = gia.id;
  if row(det.wrapper, det.base_cost, det.yield_rate, det.income_treatment, det.case_id) is distinct from row('gia'::text, 70000::numeric(14,2), 0.02::numeric(9,6), 'distribute'::text, c.id) then
    raise exception 'FAIL: details not saved';
  end if;

  -- the defaults: no yield, income reinvested, growth at the setting, no charge
  solo := public.save_investment(null, asset || jsonb_build_object('name', 'Ann GIA', 'current_value', 20000),
    jsonb_build_array(jsonb_build_object('person_id', ann, 'share', 1)), jsonb_build_object('base_cost', 15000));
  set constraints all immediate;
  set constraints all deferred;
  if (select row(a.growth_rate, a.annual_charge, d.yield_rate, d.income_treatment) from public.assets a join public.investment_details d on d.asset_id = a.id where a.id = solo.id)
     is distinct from row(null::numeric(9,6), null::numeric(9,6), 0::numeric(9,6), 'reinvest'::text) then
    raise exception 'FAIL: defaults wrong';
  end if;

  -- a sale from it, in the base scenario
  insert into public.scenario_events (case_id, scenario_id, event_type, investment_id, trigger_kind, trigger_value, params)
  values (c.id, base, 'investment_sale', solo.id, 'tax_year', 2028, sale);

  -- replacing it keeps its sales (the details are updated, not deleted)
  solo := public.save_investment(solo.id, asset || jsonb_build_object('name', 'Ann GIA', 'current_value', 21000),
    jsonb_build_array(jsonb_build_object('person_id', bob, 'share', 1)), jsonb_build_object('base_cost', 16000, 'yield_rate', 0.03));
  set constraints all immediate;
  set constraints all deferred;
  if (select row(a.current_value, o.person_id, d.base_cost, d.yield_rate)
      from public.assets a join public.asset_ownership o on o.asset_id = a.id join public.investment_details d on d.asset_id = a.id where a.id = solo.id)
     is distinct from row(21000::numeric(14,2), bob, 16000::numeric(14,2), 0.03::numeric(9,6)) then
    raise exception 'FAIL: replace wrong';
  end if;
  if (select count(*) from public.scenario_events where investment_id = solo.id) <> 1 then raise exception 'FAIL: replacing the GIA lost its sale'; end if;

  -- an unknown id can't be saved as an investment, nor a cash account's
  cash := public.save_cash_account(null, asset || jsonb_build_object('name', 'Saver', 'current_value', 1000),
    jsonb_build_array(jsonb_build_object('person_id', ann, 'share', 1)), '{}'::jsonb);
  begin
    set constraints all deferred;
    perform public.save_investment('00000000-0000-4000-a000-00000000dead', asset || jsonb_build_object('name', 'X', 'current_value', 1),
      jsonb_build_array(jsonb_build_object('person_id', ann, 'share', 1)), jsonb_build_object('base_cost', 1));
    raise exception 'FAIL: unknown id saved';
  exception when no_data_found then null;
  end;
  begin
    set constraints all deferred;
    perform public.save_investment(cash.id, asset || jsonb_build_object('name', 'X', 'current_value', 1),
      jsonb_build_array(jsonb_build_object('person_id', ann, 'share', 1)), jsonb_build_object('base_cost', 1));
    raise exception 'FAIL: a cash account saved as an investment';
  exception when no_data_found then null;
  end;

  -- someone from another household can't own it
  begin
    set constraints all deferred;
    perform public.save_investment(null, asset || jsonb_build_object('name', 'X', 'current_value', 1),
      jsonb_build_array(jsonb_build_object('person_id', zed, 'share', 1)), jsonb_build_object('base_cost', 1));
    raise exception 'FAIL: owner from another household';
  exception when foreign_key_violation then null;
  end;

  -- the rules across the tables
  begin
    set constraints all deferred;
    perform public.save_investment(null, asset || jsonb_build_object('name', 'X', 'current_value', 1),
      jsonb_build_array(jsonb_build_object('person_id', ann, 'share', 0.5), jsonb_build_object('person_id', bob, 'share', 0.4)), jsonb_build_object('base_cost', 1));
    set constraints all immediate;
    raise exception 'FAIL: shares not totalling 1';
  exception when check_violation then
    if sqlerrm not like '%asset_ownership_total%' then raise; end if;
  end;
  begin
    set constraints all deferred;
    delete from public.investment_details where asset_id = gia.id;
    set constraints all immediate;
    raise exception 'FAIL: an investment without details';
  exception when check_violation then
    if sqlerrm not like '%investment_details_required%' then raise; end if;
  end;

  -- column rules
  set constraints all deferred;
  begin
    perform public.save_investment(null, asset || jsonb_build_object('name', 'X', 'current_value', 1),
      jsonb_build_array(jsonb_build_object('person_id', ann, 'share', 1)), '{}'::jsonb);
    raise exception 'FAIL: no base cost';
  exception when not_null_violation then null; end;
  begin update public.investment_details set wrapper = 'isa' where asset_id = gia.id; raise exception 'FAIL: an ISA wrapper (Phase 5)';
  exception when check_violation then null; end;
  begin update public.investment_details set base_cost = -1 where asset_id = gia.id; raise exception 'FAIL: negative base cost';
  exception when check_violation then null; end;
  begin update public.investment_details set yield_rate = 0.201 where asset_id = gia.id; raise exception 'FAIL: yield over 20 percent';
  exception when check_violation then null; end;
  begin update public.investment_details set income_treatment = 'accumulate' where asset_id = gia.id; raise exception 'FAIL: unknown income treatment';
  exception when check_violation then null; end;
  begin
    insert into public.investment_details (asset_id, case_id, category, base_cost) values (cash.id, c.id, 'cash', 0);
    raise exception 'FAIL: details for another category';
  exception when check_violation then null; end;

  -- sale rules: it names an investment and only that, in a tax year
  begin
    insert into public.scenario_events (case_id, scenario_id, event_type, trigger_kind, trigger_value, params) values (c.id, base, 'investment_sale', 'tax_year', 2028, sale);
    raise exception 'FAIL: a sale with no investment';
  exception when check_violation then null; end;
  begin
    insert into public.scenario_events (case_id, scenario_id, event_type, investment_id, trigger_kind, trigger_value, params) values (c.id, base, 'investment_sale', gia.id, 'age', 60, sale);
    raise exception 'FAIL: a sale at an age';
  exception when check_violation then null; end;
  begin
    insert into public.scenario_events (case_id, scenario_id, event_type, investment_id, trigger_kind, trigger_value, params) values (c.id, base, 'investment_sale', gia.id, 'tax_year', 1999, sale);
    raise exception 'FAIL: a sale in 1999';
  exception when check_violation then null; end;
  begin
    insert into public.scenario_events (case_id, scenario_id, event_type, investment_id, trigger_kind, trigger_value, params) values (c.id, base, 'investment_sale', gia.id, null, null, sale);
    raise exception 'FAIL: a sale with no year';
  exception when check_violation then null; end;
  begin
    insert into public.scenario_events (case_id, scenario_id, event_type, investment_id, dc_pension_id, trigger_kind, trigger_value, params) values (c.id, base, 'dc_small_pot', gia.id, null, 'age', 60, '{}');
    raise exception 'FAIL: a DC plan naming an investment';
  exception when check_violation then null; end;
  begin
    insert into public.scenario_events (case_id, scenario_id, event_type, investment_id, trigger_kind, trigger_value, params) values (c.id, base, 'investment_sale', cash.id, 'tax_year', 2028, sale);
    raise exception 'FAIL: a sale from a cash account';
  exception when foreign_key_violation then null; end;

  insert into public.scenario_events (case_id, scenario_id, event_type, investment_id, trigger_kind, trigger_value, params)
  values (c.id, base, 'investment_sale', gia.id, 'tax_year', 2027, sale);

  -- duplicate_scenario copies the sales, for the same GIAs
  dup := public.duplicate_scenario(base, 'Sell more');
  if (select count(*) from public.scenario_events where scenario_id = dup.id and event_type = 'investment_sale' and investment_id in (gia.id, solo.id)) <> 2 then
    raise exception 'FAIL: duplicate_scenario didn''t copy the sales';
  end if;

  -- clone_case copies each GIA with its owners, details and sales, independently
  c2 := public.clone_case(c.id, 'Model 2027', '2027-11-15', 2027::smallint);
  set constraints all immediate;
  set constraints all deferred;
  if (select count(*) from public.investment_details where case_id = c2.id) <> 2 then raise exception 'FAIL: investment details not copied by clone_case'; end if;
  if (select row(a.current_value, a.growth_rate, a.annual_charge, d.wrapper, d.base_cost, d.yield_rate, d.income_treatment, d.case_id,
                 (select sum(share) from public.asset_ownership where asset_id = a.id), (select count(*) from public.asset_ownership where asset_id = a.id))
      from public.assets a join public.investment_details d on d.asset_id = a.id where a.case_id = c2.id and a.name = 'Joint GIA')
     is distinct from row(100000::numeric(14,2), 0.06::numeric(9,6), 0.0075::numeric(9,6), 'gia'::text, 70000::numeric(14,2), 0.02::numeric(9,6), 'distribute'::text, c2.id, 1::numeric, 2::bigint) then
    raise exception 'FAIL: GIA not copied correctly';
  end if;
  if (select count(*) from public.scenario_events e join public.assets a on a.id = e.investment_id
      where e.case_id = c2.id and e.event_type = 'investment_sale' and a.case_id = c2.id) <> 4 then
    raise exception 'FAIL: sales not copied by clone_case (2 scenarios x 2 sales, pointing at the copied GIAs)';
  end if;
  update public.investment_details set base_cost = 1 where case_id = c2.id;
  if (select base_cost from public.investment_details where asset_id = gia.id) <> 70000 then
    raise exception 'FAIL: editing the clone''s GIA changed the original';
  end if;

  -- deleting a GIA removes its owners, details and sales
  delete from public.assets where id = gia.id;
  set constraints all immediate;
  set constraints all deferred;
  if exists (select 1 from public.asset_ownership where asset_id = gia.id) or exists (select 1 from public.investment_details where asset_id = gia.id)
     or exists (select 1 from public.scenario_events where investment_id = gia.id) then
    raise exception 'FAIL: owners, details or sales left behind';
  end if;
end;
$$;

-- User B sees nothing and can't change A's
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000d2","role":"authenticated"}', true);
do $$
begin
  if (select count(*) from public.investment_details) <> 0 then raise exception 'FAIL: B sees A''s investment details'; end if;
  update public.investment_details set base_cost = 1;
  delete from public.investment_details;
  begin
    perform public.save_investment((select '00000000-0000-4000-a000-00000000beef'::uuid), '{}'::jsonb, '[{"person_id": "95000000-0000-4000-a000-000000000001", "share": 1}]'::jsonb, '{"base_cost": 1}'::jsonb);
    raise exception 'FAIL: B saved over A';
  exception when no_data_found then null;
  end;
end;
$$;

-- Signed out: no access
reset role;
set local role anon;
do $$
begin
  perform 1 from public.investment_details;
  raise exception 'FAIL: anon can read investment details';
exception when insufficient_privilege then null;
end;
$$;

-- Back as A: B changed nothing
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000d1","role":"authenticated"}', true);
do $$
begin
  if (select count(*) from public.investment_details where base_cost = 1) <> 2 or (select count(*) from public.investment_details) <> 3 then
    raise exception 'FAIL: B changed or deleted A''s investment details';
  end if;
end;
$$;

reset role;
select 'gia tests: ALL PASSED' as result;

rollback;
