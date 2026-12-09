-- FAT-90 (and FAT-91's capital losses brought forward): property purchase details for CGT (capital_improvements), the periods lived in (property_residence_periods)
-- and property sales (scenario_events property_sale). Run against DEV only: pnpm db:test
-- One transaction, rolled back at the end. Failed assertions raise and abort.
-- The cross-table rules are deferred to commit, so each check runs `set constraints all immediate`
-- inside a sub-block to see the error now.

begin;

insert into auth.users (id, email, aud, role)
values ('00000000-0000-4000-a000-0000000000e1', 'property-sale-test-a@example.invalid', 'authenticated', 'authenticated'),
       ('00000000-0000-4000-a000-0000000000e2', 'property-sale-test-b@example.invalid', 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000e1","role":"authenticated"}', true);

insert into public.clients (id, name) values ('96000000-0000-4000-a000-000000000001', 'Household one');
insert into public.people (id, client_id, first_name, is_client, date_of_birth, sex) values
  ('97000000-0000-4000-a000-000000000001', '96000000-0000-4000-a000-000000000001', 'Ann', true, '1970-06-15', 'female'),
  ('97000000-0000-4000-a000-000000000002', '96000000-0000-4000-a000-000000000001', 'Bob', true, '1968-01-01', 'male');

do $$
declare
  c      public.cases;
  c2     public.cases;
  base   uuid;
  ann    constant uuid := '97000000-0000-4000-a000-000000000001';
  bob    constant uuid := '97000000-0000-4000-a000-000000000002';
  flat   public.assets;
  gia    public.assets;
  asset  jsonb;
  owners jsonb;
  det    jsonb := jsonb_build_object('property_use', 'buy_to_let', 'purchase_price', 150000, 'purchase_date', '2016-04-06', 'purchase_costs', 5000, 'capital_improvements', 15000);
  sale   jsonb := '{"price": null, "saleCostsRate": null}';
  dup    public.scenarios;
begin
  c := public.create_case('96000000-0000-4000-a000-000000000001', 'Model 2026', '2026-12-01', 2026::smallint);
  select id into base from public.scenarios where case_id = c.id and is_base;
  asset := jsonb_build_object('case_id', c.id, 'client_id', c.client_id, 'value_as_at', '2026-11-01');
  owners := jsonb_build_array(jsonb_build_object('person_id', ann, 'share', 0.5), jsonb_build_object('person_id', bob, 'share', 0.5));

  -- save_property writes the improvements and the periods lived in
  flat := public.save_property(null, asset || jsonb_build_object('name', '14 Mill Lane', 'current_value', 250000), owners, det,
    jsonb_build_array(jsonb_build_object('from_date', '2016-04-06', 'to_date', '2021-04-06'), jsonb_build_object('from_date', '2024-04-06', 'to_date', null)));
  set constraints all immediate;
  set constraints all deferred;
  if (select capital_improvements from public.property_details where asset_id = flat.id) <> 15000 then raise exception 'FAIL: improvements not saved'; end if;
  if (select array_agg(row(from_date, to_date, case_id)::text order by from_date) from public.property_residence_periods where asset_id = flat.id)
     is distinct from array[row('2016-04-06'::date, '2021-04-06'::date, c.id)::text, row('2024-04-06'::date, null::date, c.id)::text] then
    raise exception 'FAIL: periods not saved';
  end if;

  -- a sale of it, in the base scenario
  insert into public.scenario_events (case_id, scenario_id, event_type, property_id, trigger_kind, trigger_value, params)
  values (c.id, base, 'property_sale', flat.id, 'tax_year', 2030, sale);

  -- saving it again replaces the periods and keeps its sale (the details are updated, not deleted)
  flat := public.save_property(flat.id, asset || jsonb_build_object('name', '14 Mill Lane', 'current_value', 260000), owners, det || '{"capital_improvements": 20000}',
    jsonb_build_array(jsonb_build_object('from_date', '2016-04-06', 'to_date', '2020-04-06')));
  set constraints all immediate;
  set constraints all deferred;
  if (select count(*) from public.property_residence_periods where asset_id = flat.id) <> 1 then raise exception 'FAIL: periods not replaced'; end if;
  if (select capital_improvements from public.property_details where asset_id = flat.id) <> 20000 then raise exception 'FAIL: improvements not updated'; end if;
  if (select count(*) from public.scenario_events where property_id = flat.id) <> 1 then raise exception 'FAIL: saving the property lost its sale'; end if;

  -- without periods (the 4-argument call the old app made is gone; the default is none)
  perform public.save_property(flat.id, asset || jsonb_build_object('name', '14 Mill Lane', 'current_value', 260000), owners, det);
  set constraints all immediate;
  set constraints all deferred;
  if exists (select 1 from public.property_residence_periods where asset_id = flat.id) then raise exception 'FAIL: no periods should leave none'; end if;
  perform public.save_property(flat.id, asset || jsonb_build_object('name', '14 Mill Lane', 'current_value', 260000), owners, det,
    jsonb_build_array(jsonb_build_object('from_date', '2016-04-06', 'to_date', '2021-04-06')));

  -- column rules
  begin
    perform public.save_property(flat.id, asset || jsonb_build_object('name', 'X', 'current_value', 1), owners, det, '{"from_date": "2016-04-06"}'::jsonb);
    raise exception 'FAIL: periods not a list';
  exception when check_violation then null; end;
  begin
    perform public.save_property(flat.id, asset || jsonb_build_object('name', 'X', 'current_value', 1), owners, det,
      jsonb_build_array(jsonb_build_object('from_date', '2021-04-06', 'to_date', '2016-04-06')));
    raise exception 'FAIL: a period ending before it starts';
  exception when check_violation then null; end;
  begin update public.property_details set capital_improvements = -1 where asset_id = flat.id; raise exception 'FAIL: negative improvements';
  exception when check_violation then null; end;

  -- sale rules: it names a property and only that, in a tax year, once per scenario
  gia := public.save_investment(null, asset || jsonb_build_object('name', 'GIA', 'current_value', 1000),
    jsonb_build_array(jsonb_build_object('person_id', ann, 'share', 1)), jsonb_build_object('base_cost', 1000));
  begin
    insert into public.scenario_events (case_id, scenario_id, event_type, property_id, trigger_kind, trigger_value, params) values (c.id, base, 'property_sale', flat.id, 'tax_year', 2031, sale);
    raise exception 'FAIL: two sales of one property';
  exception when unique_violation then
    if sqlerrm not like '%scenario_events_one_property_sale%' then raise; end if;
  end;
  begin
    insert into public.scenario_events (case_id, scenario_id, event_type, trigger_kind, trigger_value, params) values (c.id, base, 'property_sale', 'tax_year', 2030, sale);
    raise exception 'FAIL: a sale with no property';
  exception when check_violation then null; end;
  begin
    insert into public.scenario_events (case_id, scenario_id, event_type, property_id, trigger_kind, trigger_value, params) values (c.id, base, 'property_sale', flat.id, 'age', 60, sale);
    raise exception 'FAIL: a sale at an age';
  exception when check_violation then null; end;
  begin
    insert into public.scenario_events (case_id, scenario_id, event_type, property_id, investment_id, trigger_kind, trigger_value, params) values (c.id, base, 'property_sale', flat.id, gia.id, 'tax_year', 2030, sale);
    raise exception 'FAIL: a sale naming an investment too';
  exception when check_violation then null; end;
  begin
    insert into public.scenario_events (case_id, scenario_id, event_type, property_id, investment_id, trigger_kind, trigger_value, params) values (c.id, base, 'investment_sale', flat.id, gia.id, 'tax_year', 2030, '{}');
    raise exception 'FAIL: an investment sale naming a property';
  exception when check_violation then null; end;
  begin
    insert into public.scenario_events (case_id, scenario_id, event_type, property_id, trigger_kind, trigger_value, params) values (c.id, base, 'property_sale', gia.id, 'tax_year', 2030, sale);
    raise exception 'FAIL: a sale of an investment as a property';
  exception when foreign_key_violation then null; end;

  -- duplicate_scenario copies the sale
  dup := public.duplicate_scenario(base, 'Sell later');
  if (select count(*) from public.scenario_events where scenario_id = dup.id and event_type = 'property_sale' and property_id = flat.id) <> 1 then
    raise exception 'FAIL: duplicate_scenario didn''t copy the sale';
  end if;

  -- capital losses brought forward (FAT-91): none by default, never negative
  insert into public.case_person_profiles (case_id, client_id, person_id) values (c.id, c.client_id, ann)
  on conflict (case_id, person_id) do nothing;
  if (select capital_losses_bf from public.case_person_profiles where case_id = c.id and person_id = ann) <> 0 then
    raise exception 'FAIL: capital_losses_bf default';
  end if;
  begin update public.case_person_profiles set capital_losses_bf = -1 where case_id = c.id and person_id = ann; raise exception 'FAIL: negative capital losses';
  exception when check_violation then null; end;
  update public.case_person_profiles set capital_losses_bf = 12000 where case_id = c.id and person_id = ann;

  -- clone_case copies the improvements, periods and sales, pointing at the copied property, and the capital losses
  c2 := public.clone_case(c.id, 'Model 2027', '2027-11-15', 2027::smallint);
  if (select capital_losses_bf from public.case_person_profiles where case_id = c2.id and person_id = ann) is distinct from 12000::numeric(14,2) then
    raise exception 'FAIL: capital_losses_bf not copied';
  end if;
  set constraints all immediate;
  set constraints all deferred;
  if (select row(d.capital_improvements, (select count(*) from public.property_residence_periods r where r.asset_id = d.asset_id and r.case_id = c2.id))
      from public.property_details d where d.case_id = c2.id)
     is distinct from row(15000::numeric(14,2), 1::bigint) then
    raise exception 'FAIL: improvements or periods not copied by clone_case';
  end if;
  if (select count(*) from public.scenario_events e join public.property_details d on d.asset_id = e.property_id
      where e.case_id = c2.id and e.event_type = 'property_sale' and d.case_id = c2.id) <> 2 then
    raise exception 'FAIL: sales not copied by clone_case (2 scenarios, pointing at the copied property)';
  end if;
  update public.property_residence_periods set to_date = '2022-04-06' where case_id = c2.id;
  if (select to_date from public.property_residence_periods where asset_id = flat.id) <> '2021-04-06' then
    raise exception 'FAIL: editing the clone''s periods changed the original';
  end if;

  -- deleting the property removes its periods and sales
  delete from public.assets where id = flat.id;
  set constraints all immediate;
  set constraints all deferred;
  if exists (select 1 from public.property_residence_periods where asset_id = flat.id) or exists (select 1 from public.scenario_events where property_id = flat.id) then
    raise exception 'FAIL: periods or sales left behind';
  end if;
end;
$$;

-- User B sees nothing and can't change A's
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000e2","role":"authenticated"}', true);
do $$
begin
  if (select count(*) from public.property_residence_periods) <> 0 then raise exception 'FAIL: B sees A''s periods'; end if;
  update public.property_residence_periods set to_date = null;
  delete from public.property_residence_periods;
end;
$$;

-- Signed out: no access
reset role;
set local role anon;
do $$
begin
  perform 1 from public.property_residence_periods;
  raise exception 'FAIL: anon can read periods';
exception when insufficient_privilege then null;
end;
$$;

-- Back as A: B changed nothing
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000e1","role":"authenticated"}', true);
do $$
begin
  if (select count(*) from public.property_residence_periods where to_date = '2022-04-06') <> 1 then
    raise exception 'FAIL: B changed or deleted A''s periods';
  end if;
end;
$$;

reset role;
select 'property sales tests: ALL PASSED' as result;

rollback;
