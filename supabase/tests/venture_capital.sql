-- FAT-98: VCT, EIS and SEIS holdings (investments with wrapper vct, eis or seis), their subscription lots, and new
-- subscriptions as a scenario choice.
-- Run against DEV only: pnpm db:test. One transaction, rolled back at the end. Failed assertions raise and abort.
-- The cross-table asset rules are deferred to commit, so checks run `set constraints all immediate` to see them now.

begin;

insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-a000-0000000000e3', 'venture-test-a@example.invalid', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-a000-0000000000e4', 'venture-test-b@example.invalid', 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000e3","role":"authenticated"}', true);

insert into public.clients (id, name) values ('96000000-0000-4000-a000-000000000003', 'Venture household');
insert into public.people (id, client_id, first_name, is_client, date_of_birth, sex) values
  ('97000000-0000-4000-a000-000000000021', '96000000-0000-4000-a000-000000000003', 'Ann', true, '1970-06-15', 'female'),
  ('97000000-0000-4000-a000-000000000022', '96000000-0000-4000-a000-000000000003', 'Bob', true, '1968-01-01', 'male');

do $$
declare
  c      public.cases;
  c2     public.cases;
  base   uuid;
  ann    constant uuid := '97000000-0000-4000-a000-000000000021';
  bob    constant uuid := '97000000-0000-4000-a000-000000000022';
  vct    public.assets;
  eis    public.assets;
  gia    public.assets;
  lot    public.subscription_lots;
  asset  jsonb;
  w      text;
begin
  foreach w in array array['vct', 'eis', 'seis'] loop
    if not exists (select 1 from public.asset_types where code = w and category = 'investment' and default_growth_key = 'economic.investmentReturn') then
      raise exception 'FAIL: % asset type missing', w;
    end if;
  end loop;

  c := public.create_case('96000000-0000-4000-a000-000000000003', 'Model 2026', '2026-12-01', 2026::smallint);
  select id into base from public.scenarios where case_id = c.id and is_base;
  asset := jsonb_build_object('case_id', c.id, 'client_id', c.client_id, 'value_as_at', '2026-11-01');

  vct := public.save_investment(null, asset || jsonb_build_object('name', 'Octopus VCT', 'current_value', 48000),
    jsonb_build_array(jsonb_build_object('person_id', ann, 'share', 1)), jsonb_build_object('wrapper', 'vct', 'base_cost', 0));
  eis := public.save_investment(null, asset || jsonb_build_object('name', 'EIS fund', 'current_value', 20000),
    jsonb_build_array(jsonb_build_object('person_id', ann, 'share', 1)), jsonb_build_object('wrapper', 'eis', 'base_cost', 0));
  gia := public.save_investment(null, asset || jsonb_build_object('name', 'GIA', 'current_value', 5000),
    jsonb_build_array(jsonb_build_object('person_id', ann, 'share', 1)), jsonb_build_object('base_cost', 5000));
  set constraints all immediate;
  set constraints all deferred;
  if vct.asset_type <> 'vct' or eis.asset_type <> 'eis' then raise exception 'FAIL: not saved with their types'; end if;

  -- one owner
  begin
    perform public.save_investment(null, asset || jsonb_build_object('name', 'Joint SEIS', 'current_value', 1),
      jsonb_build_array(jsonb_build_object('person_id', ann, 'share', 0.5), jsonb_build_object('person_id', bob, 'share', 0.5)),
      jsonb_build_object('wrapper', 'seis', 'base_cost', 0));
    set constraints all immediate;
    raise exception 'FAIL: a joint SEIS holding';
  exception when check_violation then
    if sqlerrm not like '%asset_ownership_venture_one_owner%' then raise; end if;
  end;
  set constraints all deferred;

  -- lots: one with relief, one bought second-hand (no relief)
  insert into public.subscription_lots (id, asset_id, case_id, subscription_date, amount, relief_rate, relief_amount, claim_tax_year)
  values ('98000000-0000-4000-a000-000000000031', vct.id, c.id, '2022-02-12', 15000, 0.3, null, 2021) returning * into lot;
  insert into public.subscription_lots (asset_id, case_id, subscription_date, amount)
  values (vct.id, c.id, '2023-05-01', 5000);
  insert into public.subscription_lots (asset_id, case_id, subscription_date, amount, relief_rate, relief_amount, claim_tax_year)
  values (eis.id, c.id, '2025-01-10', 10000, 0.3, 2000, 2024);
  set constraints all immediate;
  set constraints all deferred;

  -- the lot rules
  begin insert into public.subscription_lots (asset_id, case_id, subscription_date, amount) values (gia.id, c.id, '2025-01-01', 100);
    set constraints all immediate; raise exception 'FAIL: a lot on a GIA';
  exception when check_violation then if sqlerrm not like '%subscription_lots_asset_kind%' then raise; end if; end;
  set constraints all deferred;
  begin insert into public.subscription_lots (asset_id, case_id, subscription_date, amount) values (vct.id, c.id, '2026-11-02', 100);
    set constraints all immediate; raise exception 'FAIL: a lot after the valuation date';
  exception when check_violation then if sqlerrm not like '%subscription_lots_date%' then raise; end if; end;
  set constraints all deferred;
  begin insert into public.subscription_lots (asset_id, case_id, subscription_date, amount) values (vct.id, c.id, '2025-01-01', 0);
    raise exception 'FAIL: a nil lot';
  exception when check_violation then null; end;
  begin insert into public.subscription_lots (asset_id, case_id, subscription_date, amount, relief_rate) values (vct.id, c.id, '2025-01-01', 100, 1.5);
    raise exception 'FAIL: a rate over 1';
  exception when check_violation then null; end;
  begin insert into public.subscription_lots (asset_id, case_id, subscription_date, amount, relief_rate) values (vct.id, c.id, '2025-01-01', 100, 0.3);
    raise exception 'FAIL: a rate with no claim year';
  exception when check_violation then if sqlerrm not like '%subscription_lots_claim%' then raise; end if; end;
  begin insert into public.subscription_lots (asset_id, case_id, subscription_date, amount, relief_rate, relief_amount, claim_tax_year) values (vct.id, c.id, '2025-01-01', 10000, 0.3, 3001, 2024);
    raise exception 'FAIL: relief over rate × amount';
  exception when check_violation then if sqlerrm not like '%subscription_lots_relief%' then raise; end if; end;

  -- new subscriptions: £20,000 a year to 2030, and the check
  insert into public.scenario_events (case_id, scenario_id, event_type, investment_id, trigger_kind, trigger_value, params)
  values (c.id, base, 'investment_subscription', vct.id, 'tax_year', 2026,
    '{"amount": 20000, "endTaxYear": 2030, "increase": "none", "increaseRate": null, "carryBack": false}');
  begin insert into public.scenario_events (case_id, scenario_id, event_type, investment_id, trigger_kind, trigger_value, params)
    values (c.id, base, 'investment_subscription', vct.id, 'tax_year', 2026, '{"amount": 0, "endTaxYear": null}');
    raise exception 'FAIL: a nil subscription';
  exception when check_violation then if sqlerrm not like '%scenario_events_investment_subscription%' then raise; end if; end;
  begin insert into public.scenario_events (case_id, scenario_id, event_type, investment_id, trigger_kind, trigger_value, params)
    values (c.id, base, 'investment_subscription', vct.id, 'tax_year', 2028, '{"amount": 100, "endTaxYear": 2027}');
    raise exception 'FAIL: ends before it starts';
  exception when check_violation then if sqlerrm not like '%scenario_events_investment_subscription%' then raise; end if; end;
  begin insert into public.scenario_events (case_id, scenario_id, event_type, trigger_kind, trigger_value, params)
    values (c.id, base, 'investment_subscription', 'tax_year', 2026, '{"amount": 100, "endTaxYear": null}');
    raise exception 'FAIL: a subscription into nothing';
  exception when check_violation then if sqlerrm not like '%scenario_events_investment_subscription%' then raise; end if; end;

  -- clone_case copies the lots and the subscription
  c2 := public.clone_case(c.id, 'Model 2027', '2027-11-15', 2027::smallint);
  if (select count(*) from public.subscription_lots k join public.assets a on a.id = k.asset_id where k.case_id = c2.id and a.case_id = c2.id) <> 3 then
    raise exception 'FAIL: clone_case didn''t copy the lots';
  end if;
  if not exists (select 1 from public.subscription_lots k where k.case_id = c2.id and k.amount = 10000 and k.relief_amount = 2000 and k.claim_tax_year = 2024) then
    raise exception 'FAIL: clone_case lost a lot''s relief';
  end if;
  if not exists (select 1 from public.scenario_events e where e.case_id = c2.id and e.event_type = 'investment_subscription' and (e.params->>'amount')::numeric = 20000) then
    raise exception 'FAIL: clone_case didn''t copy the subscription';
  end if;
end;
$$;

-- RLS: another adviser can't see the lots
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000e4","role":"authenticated"}', true);
do $$
begin
  if exists (select 1 from public.subscription_lots where id = '98000000-0000-4000-a000-000000000031') then
    raise exception 'FAIL: another user can read a lot';
  end if;
end;
$$;

-- deleting the holding deletes its lots and subscriptions
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000e3","role":"authenticated"}', true);
do $$
declare v uuid := (select a.id from public.assets a join public.cases k on k.id = a.case_id where a.name = 'Octopus VCT' and k.name = 'Model 2026');
begin
  delete from public.assets where id = v;
  set constraints all immediate;
  if exists (select 1 from public.subscription_lots where asset_id = v) then raise exception 'FAIL: lots outlived their holding'; end if;
  if exists (select 1 from public.scenario_events where investment_id = v) then raise exception 'FAIL: subscriptions outlived their holding'; end if;
end;
$$;

reset role;
select 'venture capital tests: ALL PASSED' as result;

rollback;
