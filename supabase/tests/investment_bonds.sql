-- FAT-93: investment bonds (assets in category investment, type onshore_bond or offshore_bond, with bond_details and
-- bond_premiums) and their withdrawals (scenario_events bond_withdrawal). Run against DEV only: pnpm db:test
-- One transaction, rolled back at the end. Failed assertions raise and abort.
-- The cross-table rules are deferred to commit, so each check runs `set constraints all immediate`
-- inside a sub-block to see the error now.

begin;

insert into auth.users (id, email, aud, role)
values ('00000000-0000-4000-a000-0000000000e1', 'bond-test-a@example.invalid', 'authenticated', 'authenticated'),
       ('00000000-0000-4000-a000-0000000000e2', 'bond-test-b@example.invalid', 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000e1","role":"authenticated"}', true);

insert into public.clients (id, name) values
  ('96000000-0000-4000-a000-000000000001', 'Household one'),
  ('96000000-0000-4000-a000-000000000002', 'Household two');
insert into public.people (id, client_id, first_name, is_client, date_of_birth, sex) values
  ('97000000-0000-4000-a000-000000000001', '96000000-0000-4000-a000-000000000001', 'Ann', true, '1960-06-15', 'female'),
  ('97000000-0000-4000-a000-000000000003', '96000000-0000-4000-a000-000000000001', 'Bob', true, '1958-01-01', 'male'),
  ('97000000-0000-4000-a000-000000000002', '96000000-0000-4000-a000-000000000002', 'Zed', true, '1960-01-01', 'male');

do $$
declare
  c      public.cases;
  c2     public.cases;
  base   uuid;
  dup    public.scenarios;
  ann    constant uuid := '97000000-0000-4000-a000-000000000001';
  bob    constant uuid := '97000000-0000-4000-a000-000000000003';
  zed    constant uuid := '97000000-0000-4000-a000-000000000002';
  bond   public.assets;
  solo   public.assets;
  gia    public.assets;
  det    public.bond_details;
  asset  jsonb;
  ann1   jsonb := jsonb_build_array(jsonb_build_object('person_id', '97000000-0000-4000-a000-000000000001', 'share', 1));
  prem   jsonb := '[{"premium_date": "2016-05-01", "amount": 100000, "segments": 100}]';
  draw   jsonb := '{"basis": "premiums", "amount": null, "rate": 0.05, "endTaxYear": 2035, "increase": "none", "increaseRate": null}';
begin
  if (select count(*) from public.asset_types where code in ('onshore_bond', 'offshore_bond') and category = 'investment' and default_growth_key = 'economic.investmentReturn') <> 2 then
    raise exception 'FAIL: bond asset types missing';
  end if;

  c := public.create_case('96000000-0000-4000-a000-000000000001', 'Model 2026', '2026-12-01', 2026::smallint);
  select id into base from public.scenarios where case_id = c.id and is_base;
  asset := jsonb_build_object('case_id', c.id, 'client_id', c.client_id, 'value_as_at', '2026-11-01');

  -- save_bond writes the asset, its owners, its details and its premiums: a joint offshore bond with a top-up
  bond := public.save_bond(null, asset || jsonb_build_object('name', 'Offshore bond', 'current_value', 150000, 'growth_rate', 0.05, 'annual_charge', 0.01),
    jsonb_build_array(jsonb_build_object('person_id', ann, 'share', 0.5), jsonb_build_object('person_id', bob, 'share', 0.5)),
    jsonb_build_object('wrapper', 'offshore_bond', 'withdrawals_to_date', 20000, 'gains_taxed', 1500, 'allowance_available', 12000),
    '[{"premium_date": "2016-05-01", "amount": 100000, "segments": 100}, {"premium_date": "2020-09-15", "amount": 20000, "segments": 20}]');
  set constraints all immediate;
  set constraints all deferred;
  if bond.category <> 'investment' or bond.asset_type <> 'offshore_bond' or bond.growth_rate <> 0.05 or bond.annual_charge <> 0.01 then
    raise exception 'FAIL: not saved as an offshore bond';
  end if;
  if (select count(*) from public.asset_ownership where asset_id = bond.id) <> 2 then raise exception 'FAIL: owners not saved'; end if;
  select * into det from public.bond_details where asset_id = bond.id;
  if row(det.wrapper, det.withdrawals_to_date, det.gains_taxed, det.allowance_available, det.case_id)
     is distinct from row('offshore_bond'::text, 20000::numeric(14,2), 1500::numeric(14,2), 12000::numeric(14,2), c.id) then
    raise exception 'FAIL: details not saved';
  end if;
  if (select array_agg(row(premium_date, amount, segments)::text order by premium_date) from public.bond_premiums where asset_id = bond.id)
     is distinct from array[row('2016-05-01'::date, 100000::numeric(14,2), 100)::text, row('2020-09-15'::date, 20000::numeric(14,2), 20)::text] then
    raise exception 'FAIL: premiums not saved';
  end if;
  if exists (select 1 from public.investment_details where asset_id = bond.id) then raise exception 'FAIL: a bond got investment details'; end if;

  -- the defaults: no history, the allowance worked out, one segment
  solo := public.save_bond(null, asset || jsonb_build_object('name', 'Onshore bond', 'current_value', 50000), ann1,
    jsonb_build_object('wrapper', 'onshore_bond'), '[{"premium_date": "2024-01-10", "amount": 40000}]');
  set constraints all immediate;
  set constraints all deferred;
  if (select row(d.withdrawals_to_date, d.gains_taxed, d.allowance_available, p.segments, a.asset_type)
      from public.assets a join public.bond_details d on d.asset_id = a.id join public.bond_premiums p on p.asset_id = a.id where a.id = solo.id)
     is distinct from row(0::numeric(14,2), 0::numeric(14,2), null::numeric(14,2), 1, 'onshore_bond'::text) then
    raise exception 'FAIL: defaults wrong';
  end if;

  -- a withdrawal plan from it, in the base scenario
  insert into public.scenario_events (case_id, scenario_id, event_type, bond_id, trigger_kind, trigger_value, params)
  values (c.id, base, 'bond_withdrawal', solo.id, 'tax_year', 2027, draw);

  -- replacing it (now offshore, new premiums) keeps its withdrawals: the details are updated, not deleted
  solo := public.save_bond(solo.id, asset || jsonb_build_object('name', 'Onshore bond', 'current_value', 52000), ann1,
    jsonb_build_object('wrapper', 'offshore_bond', 'withdrawals_to_date', 2000), '[{"premium_date": "2024-01-10", "amount": 40000, "segments": 10}, {"premium_date": "2025-01-10", "amount": 5000}]');
  set constraints all immediate;
  set constraints all deferred;
  if (select row(a.current_value, a.asset_type, d.wrapper, d.withdrawals_to_date, (select count(*) from public.bond_premiums where asset_id = a.id))
      from public.assets a join public.bond_details d on d.asset_id = a.id where a.id = solo.id)
     is distinct from row(52000::numeric(14,2), 'offshore_bond'::text, 'offshore_bond'::text, 2000::numeric(14,2), 2::bigint) then
    raise exception 'FAIL: replace wrong';
  end if;
  if (select count(*) from public.scenario_events where bond_id = solo.id) <> 1 then raise exception 'FAIL: replacing the bond lost its withdrawal'; end if;

  -- a GIA can't be saved as a bond, nor an unknown id
  gia := public.save_investment(null, asset || jsonb_build_object('name', 'GIA', 'current_value', 1000), ann1, jsonb_build_object('base_cost', 1000));
  begin
    set constraints all deferred;
    perform public.save_bond(gia.id, asset || jsonb_build_object('name', 'X', 'current_value', 1), ann1, jsonb_build_object('wrapper', 'onshore_bond'), prem);
    raise exception 'FAIL: a GIA saved as a bond';
  exception when no_data_found then null;
  end;
  begin
    set constraints all deferred;
    perform public.save_bond('00000000-0000-4000-a000-00000000dead', asset || jsonb_build_object('name', 'X', 'current_value', 1), ann1, jsonb_build_object('wrapper', 'onshore_bond'), prem);
    raise exception 'FAIL: unknown id saved';
  exception when no_data_found then null;
  end;
  -- ... nor a bond as a GIA
  begin
    set constraints all deferred;
    perform public.save_investment(bond.id, asset || jsonb_build_object('name', 'X', 'current_value', 1), ann1, jsonb_build_object('base_cost', 1));
    raise exception 'FAIL: a bond saved as a GIA';
  exception when no_data_found then null;
  end;

  -- someone from another household can't own it
  begin
    set constraints all deferred;
    perform public.save_bond(null, asset || jsonb_build_object('name', 'X', 'current_value', 1),
      jsonb_build_array(jsonb_build_object('person_id', zed, 'share', 1)), jsonb_build_object('wrapper', 'onshore_bond'), prem);
    raise exception 'FAIL: owner from another household';
  exception when foreign_key_violation then null;
  end;

  -- the rules across the tables
  begin
    set constraints all deferred;
    perform public.save_bond(null, asset || jsonb_build_object('name', 'X', 'current_value', 1), ann1, jsonb_build_object('wrapper', 'onshore_bond'), '[]');
    raise exception 'FAIL: a bond with no premiums';
  exception when check_violation then
    if sqlerrm not like '%bond_premiums_required%' then raise; end if;
  end;
  begin
    set constraints all deferred;
    delete from public.bond_premiums where asset_id = bond.id;
    set constraints all immediate;
    raise exception 'FAIL: premiums all deleted';
  exception when check_violation then
    if sqlerrm not like '%bond_premiums_required%' then raise; end if;
  end;
  begin
    set constraints all deferred;
    perform public.save_bond(null, asset || jsonb_build_object('name', 'X', 'current_value', 1), ann1, jsonb_build_object('wrapper', 'onshore_bond'),
      '[{"premium_date": "2026-11-02", "amount": 1000}]');
    set constraints all immediate;
    raise exception 'FAIL: a premium after the valuation date';
  exception when check_violation then
    if sqlerrm not like '%bond_premiums_date%' then raise; end if;
  end;
  begin
    set constraints all deferred;
    delete from public.bond_details where asset_id = bond.id;
    set constraints all immediate;
    raise exception 'FAIL: a bond without details';
  exception when check_violation then
    if sqlerrm not like '%bond_details_required%' then raise; end if;
  end;
  begin
    set constraints all deferred;
    update public.bond_details set wrapper = 'onshore_bond' where asset_id = bond.id;
    set constraints all immediate;
    raise exception 'FAIL: details not matching the asset type';
  exception when check_violation then
    if sqlerrm not like '%bond_details_wrapper%' then raise; end if;
  end;
  begin
    set constraints all deferred;
    insert into public.bond_details (asset_id, case_id, wrapper) values (gia.id, c.id, 'onshore_bond');
    set constraints all immediate;
    raise exception 'FAIL: bond details on a GIA';
  exception when check_violation then
    if sqlerrm not like '%bond_details_only%' then raise; end if;
  end;

  -- column rules
  set constraints all deferred;
  begin update public.bond_details set wrapper = 'gia' where asset_id = bond.id; raise exception 'FAIL: a GIA wrapper';
  exception when check_violation then null; end;
  begin update public.bond_details set withdrawals_to_date = -1 where asset_id = bond.id; raise exception 'FAIL: negative withdrawals';
  exception when check_violation then null; end;
  begin update public.bond_details set gains_taxed = -1 where asset_id = bond.id; raise exception 'FAIL: negative gains';
  exception when check_violation then null; end;
  begin update public.bond_details set allowance_available = -1 where asset_id = bond.id; raise exception 'FAIL: negative allowance';
  exception when check_violation then null; end;
  begin update public.bond_premiums set amount = 0 where asset_id = bond.id; raise exception 'FAIL: a zero premium';
  exception when check_violation then null; end;
  begin update public.bond_premiums set segments = 0 where asset_id = bond.id; raise exception 'FAIL: no segments';
  exception when check_violation then null; end;
  begin update public.bond_premiums set segments = 10001 where asset_id = bond.id; raise exception 'FAIL: over 10,000 segments';
  exception when check_violation then null; end;

  -- withdrawal rules: it names a bond and only that, in a tax year
  begin
    insert into public.scenario_events (case_id, scenario_id, event_type, trigger_kind, trigger_value, params) values (c.id, base, 'bond_withdrawal', 'tax_year', 2028, draw);
    raise exception 'FAIL: a withdrawal with no bond';
  exception when check_violation then null; end;
  begin
    insert into public.scenario_events (case_id, scenario_id, event_type, bond_id, trigger_kind, trigger_value, params) values (c.id, base, 'bond_withdrawal', bond.id, 'age', 60, draw);
    raise exception 'FAIL: a withdrawal at an age';
  exception when check_violation then null; end;
  begin
    insert into public.scenario_events (case_id, scenario_id, event_type, bond_id, trigger_kind, trigger_value, params) values (c.id, base, 'bond_withdrawal', bond.id, 'tax_year', 2101, draw);
    raise exception 'FAIL: a withdrawal in 2101';
  exception when check_violation then null; end;
  begin
    insert into public.scenario_events (case_id, scenario_id, event_type, bond_id, investment_id, trigger_kind, trigger_value, params) values (c.id, base, 'bond_withdrawal', bond.id, gia.id, 'tax_year', 2028, draw);
    raise exception 'FAIL: a withdrawal naming a GIA too';
  exception when check_violation then null; end;
  begin
    insert into public.scenario_events (case_id, scenario_id, event_type, bond_id, trigger_kind, trigger_value, params) values (c.id, base, 'investment_sale', bond.id, 'tax_year', 2028, '{}');
    raise exception 'FAIL: a sale naming a bond';
  exception when check_violation then null; end;
  begin
    insert into public.scenario_events (case_id, scenario_id, event_type, bond_id, trigger_kind, trigger_value, params) values (c.id, base, 'bond_withdrawal', gia.id, 'tax_year', 2028, draw);
    raise exception 'FAIL: a withdrawal from a GIA';
  exception when foreign_key_violation then null; end;
  begin
    insert into public.scenario_events (case_id, scenario_id, event_type, investment_id, trigger_kind, trigger_value, params) values (c.id, base, 'investment_sale', bond.id, 'tax_year', 2028, '{}');
    raise exception 'FAIL: a sale from a bond';
  exception when foreign_key_violation then null; end;

  insert into public.scenario_events (case_id, scenario_id, event_type, bond_id, trigger_kind, trigger_value, params)
  values (c.id, base, 'bond_withdrawal', bond.id, 'tax_year', 2026, draw);

  -- duplicate_scenario copies the withdrawals, for the same bonds
  dup := public.duplicate_scenario(base, 'Draw more');
  if (select count(*) from public.scenario_events where scenario_id = dup.id and event_type = 'bond_withdrawal' and bond_id in (bond.id, solo.id)) <> 2 then
    raise exception 'FAIL: duplicate_scenario didn''t copy the withdrawals';
  end if;

  -- clone_case copies each bond with its owners, details, premiums and withdrawals, independently
  c2 := public.clone_case(c.id, 'Model 2027', '2027-11-15', 2027::smallint);
  set constraints all immediate;
  set constraints all deferred;
  if (select count(*) from public.bond_details where case_id = c2.id) <> 2 then raise exception 'FAIL: bond details not copied by clone_case'; end if;
  if (select row(a.asset_type, a.current_value, d.wrapper, d.withdrawals_to_date, d.gains_taxed, d.allowance_available,
                 (select count(*) from public.bond_premiums p where p.asset_id = a.id and p.case_id = c2.id),
                 (select sum(segments) from public.bond_premiums p where p.asset_id = a.id),
                 (select count(*) from public.asset_ownership where asset_id = a.id))
      from public.assets a join public.bond_details d on d.asset_id = a.id where a.case_id = c2.id and a.name = 'Offshore bond')
     is distinct from row('offshore_bond'::text, 150000::numeric(14,2), 'offshore_bond'::text, 20000::numeric(14,2), 1500::numeric(14,2), 12000::numeric(14,2), 2::bigint, 120::bigint, 2::bigint) then
    raise exception 'FAIL: bond not copied correctly';
  end if;
  if (select count(*) from public.scenario_events e join public.assets a on a.id = e.bond_id
      where e.case_id = c2.id and e.event_type = 'bond_withdrawal' and a.case_id = c2.id) <> 4 then
    raise exception 'FAIL: withdrawals not copied by clone_case (2 scenarios x 2 withdrawals, pointing at the copied bonds)';
  end if;
  update public.bond_premiums set amount = 1 where case_id = c2.id;
  if (select sum(amount) from public.bond_premiums where asset_id = bond.id) <> 120000 then
    raise exception 'FAIL: editing the clone''s premiums changed the original';
  end if;

  -- deleting a bond removes its owners, details, premiums and withdrawals
  delete from public.assets where id = bond.id;
  set constraints all immediate;
  set constraints all deferred;
  if exists (select 1 from public.asset_ownership where asset_id = bond.id) or exists (select 1 from public.bond_details where asset_id = bond.id)
     or exists (select 1 from public.bond_premiums where asset_id = bond.id) or exists (select 1 from public.scenario_events where bond_id = bond.id) then
    raise exception 'FAIL: owners, details, premiums or withdrawals left behind';
  end if;
end;
$$;

-- User B sees nothing and can't change A's
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000e2","role":"authenticated"}', true);
do $$
begin
  if (select count(*) from public.bond_details) <> 0 or (select count(*) from public.bond_premiums) <> 0 then raise exception 'FAIL: B sees A''s bonds'; end if;
  update public.bond_details set gains_taxed = 1;
  update public.bond_premiums set amount = 1;
  delete from public.bond_premiums;
  delete from public.bond_details;
  begin
    perform public.save_bond((select '00000000-0000-4000-a000-00000000beef'::uuid), '{}'::jsonb, '[{"person_id": "97000000-0000-4000-a000-000000000001", "share": 1}]'::jsonb,
      '{"wrapper": "onshore_bond"}'::jsonb, '[{"premium_date": "2020-01-01", "amount": 1}]'::jsonb);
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
  begin
    perform 1 from public.bond_details;
    raise exception 'FAIL: anon can read bond details';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.bond_premiums;
    raise exception 'FAIL: anon can read bond premiums';
  exception when insufficient_privilege then null;
  end;
end;
$$;

-- Back as A: B changed nothing (the solo bond and the two clones are left)
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000e1","role":"authenticated"}', true);
do $$
begin
  -- the solo bond's 2 premiums, and the clones' 4 (set to £1 above)
  if (select count(*) from public.bond_details) <> 3 or (select count(*) from public.bond_details where gains_taxed = 1) <> 0
     or (select count(*) from public.bond_premiums) <> 6 or (select count(*) from public.bond_premiums where amount = 1) <> 4 then
    raise exception 'FAIL: B changed or deleted A''s bonds';
  end if;
end;
$$;

reset role;
select 'investment bond tests: ALL PASSED' as result;

rollback;
