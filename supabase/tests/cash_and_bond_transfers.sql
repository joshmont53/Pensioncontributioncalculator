-- FAT-175: cash and bond transfers. Which pairs of plans, owners and methods the transfer rules allow.
-- Run against DEV only: pnpm db:test. One transaction, rolled back at the end. Failed assertions raise and abort.
-- The transfer rules are deferred to commit, so checks run `set constraints all immediate` to see them now.

begin;

insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-a000-0000000000f4', 'cash-bond-transfers-test@example.invalid', 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000f4","role":"authenticated"}', true);

insert into public.clients (id, name) values ('96000000-0000-4000-a000-000000000041', 'Cash and bond transfers household');
insert into public.people (id, client_id, first_name, is_client, date_of_birth, sex) values
  ('97000000-0000-4000-a000-000000000061', '96000000-0000-4000-a000-000000000041', 'Ann', true, '1970-06-15', 'female'),
  ('97000000-0000-4000-a000-000000000062', '96000000-0000-4000-a000-000000000041', 'Bob', true, '1968-02-01', 'male'),
  ('97000000-0000-4000-a000-000000000063', '96000000-0000-4000-a000-000000000041', 'Carol', false, '1990-02-01', 'female');

do $$
declare
  c      public.cases;
  base   uuid;
  plan   public.scenarios;
  ann    constant uuid := '97000000-0000-4000-a000-000000000061';
  bob    constant uuid := '97000000-0000-4000-a000-000000000062';
  carol  constant uuid := '97000000-0000-4000-a000-000000000063';
  asset  jsonb;
  joint  jsonb;
  one_ann jsonb;
  one_bob jsonb;
  one_carol jsonb;
  prem   constant jsonb := '[{"premium_date": "2016-05-01", "amount": 100000, "segments": 100}]';
  saver1 public.assets;
  saver2 public.assets;
  annsaver public.assets;
  cisa   public.assets;
  bobisa public.assets;
  bond1  public.assets;
  bond2  public.assets;
  bobbond public.assets;
  bobnew public.assets;
  bobnew2 public.assets;
  carolnew public.assets;
  gia    public.assets;
  check_ text;
  all_   constant jsonb := '{"amount":"all"}';
begin
  c := public.create_case('96000000-0000-4000-a000-000000000041', 'Model 2026', '2026-12-01', 2026::smallint);
  select id into base from public.scenarios where case_id = c.id and is_base;
  insert into public.scenarios (case_id, name, is_base, sort_order) values (c.id, 'Move', false, 1) returning * into plan;
  asset := jsonb_build_object('case_id', c.id, 'client_id', c.client_id, 'value_as_at', '2026-11-01');
  joint := jsonb_build_array(jsonb_build_object('person_id', ann, 'share', 0.5), jsonb_build_object('person_id', bob, 'share', 0.5));
  one_ann := jsonb_build_array(jsonb_build_object('person_id', ann, 'share', 1));
  one_bob := jsonb_build_array(jsonb_build_object('person_id', bob, 'share', 1));
  one_carol := jsonb_build_array(jsonb_build_object('person_id', carol, 'share', 1));

  saver1 := public.save_cash_account(null, asset || '{"name":"Saver one","current_value":40000}', joint, '{}'::jsonb);
  saver2 := public.save_cash_account(null, asset || '{"name":"Saver two","current_value":0}', joint, '{}'::jsonb);
  annsaver := public.save_cash_account(null, asset || '{"name":"Ann saver","current_value":0}', one_ann, '{}'::jsonb);
  cisa   := public.save_cash_account(null, asset || '{"name":"Cash ISA","current_value":5000}', one_ann, '{"is_cash_isa":true}');
  bobisa := public.save_investment(null, asset || '{"name":"Bob ISA","current_value":0}', one_bob, '{"wrapper":"isa","base_cost":0}');
  gia    := public.save_investment(null, asset || '{"name":"GIA","current_value":0}', one_ann, '{"wrapper":"gia","base_cost":0}');
  bond1  := public.save_bond(null, asset || '{"name":"Bond one","current_value":120000}', one_ann, '{"wrapper":"onshore_bond"}', prem);
  bond2  := public.save_bond(null, asset || '{"name":"Bond two","current_value":0}', one_ann, '{"wrapper":"offshore_bond"}', prem);
  bobbond := public.save_bond(null, asset || '{"name":"Bob bond","current_value":10000}', one_bob, '{"wrapper":"onshore_bond"}', prem);
  bobnew := public.save_bond(null, asset || jsonb_build_object('name', 'Bob new bond', 'current_value', 0, 'scenario_id', plan.id), one_bob, '{"wrapper":"onshore_bond"}', '[]');
  bobnew2 := public.save_bond(null, asset || jsonb_build_object('name', 'Bob new bond 2', 'current_value', 0, 'scenario_id', plan.id), one_bob, '{"wrapper":"onshore_bond"}', '[]');
  carolnew := public.save_bond(null, asset || jsonb_build_object('name', 'Carol bond', 'current_value', 0, 'scenario_id', plan.id), one_carol, '{"wrapper":"onshore_bond"}', '[]');
  set constraints all immediate;
  set constraints all deferred;

  -- allowed: cash to cash (same shares), cash into an ISA from a joint account, a surrender, an assignment, a segments count
  insert into public.scenario_events (case_id, scenario_id, event_type, asset_id, target_asset_id, trigger_kind, trigger_value, params) values
    (c.id, base, 'transfer', saver1.id, saver2.id, 'tax_year', 2027, all_),
    (c.id, base, 'transfer', saver1.id, bobisa.id, 'tax_year', 2027, '{"amount":10000}'),
    (c.id, base, 'transfer', saver1.id, cisa.id, 'tax_year', 2028, all_),
    (c.id, base, 'transfer', bond1.id, bond2.id, 'tax_year', 2027, '{"amount":"all","method":"surrender","segments":50}'),
    (c.id, plan.id, 'transfer', bond1.id, bobnew.id, 'tax_year', 2027, '{"amount":"all","method":"assign_to_spouse"}');
  set constraints all immediate;
  set constraints all deferred;

  -- refused at commit
  foreach check_ in array array['cash-shares', 'isa-to-cash', 'cash-to-gia', 'cash-isa-owner', 'bond-no-method', 'bond-gia', 'bond-part',
                                'surrender-owners', 'assign-same', 'assign-old-bond', 'assign-non-client', 'assign-twice', 'segments', 'method'] loop
    begin
      if check_ = 'cash-shares' then
        insert into public.scenario_events (case_id, scenario_id, event_type, asset_id, target_asset_id, trigger_kind, trigger_value, params)
        values (c.id, base, 'transfer', saver1.id, annsaver.id, 'tax_year', 2027, all_);
      elsif check_ = 'isa-to-cash' then
        insert into public.scenario_events (case_id, scenario_id, event_type, asset_id, target_asset_id, trigger_kind, trigger_value, params)
        values (c.id, base, 'transfer', cisa.id, annsaver.id, 'tax_year', 2027, all_);
      elsif check_ = 'cash-to-gia' then
        insert into public.scenario_events (case_id, scenario_id, event_type, asset_id, target_asset_id, trigger_kind, trigger_value, params)
        values (c.id, base, 'transfer', annsaver.id, gia.id, 'tax_year', 2027, all_);
      elsif check_ = 'cash-isa-owner' then
        insert into public.scenario_events (case_id, scenario_id, event_type, asset_id, target_asset_id, trigger_kind, trigger_value, params)
        values (c.id, base, 'transfer', annsaver.id, bobisa.id, 'tax_year', 2027, all_);
      elsif check_ = 'bond-no-method' then
        insert into public.scenario_events (case_id, scenario_id, event_type, asset_id, target_asset_id, trigger_kind, trigger_value, params)
        values (c.id, base, 'transfer', bond1.id, bond2.id, 'tax_year', 2027, all_);
      elsif check_ = 'bond-gia' then
        insert into public.scenario_events (case_id, scenario_id, event_type, asset_id, target_asset_id, trigger_kind, trigger_value, params)
        values (c.id, base, 'transfer', bond1.id, gia.id, 'tax_year', 2027, '{"amount":"all","method":"surrender"}');
      elsif check_ = 'bond-part' then
        insert into public.scenario_events (case_id, scenario_id, event_type, asset_id, target_asset_id, trigger_kind, trigger_value, params)
        values (c.id, base, 'transfer', bond1.id, bond2.id, 'tax_year', 2027, '{"amount":5000,"method":"surrender"}');
      elsif check_ = 'surrender-owners' then
        insert into public.scenario_events (case_id, scenario_id, event_type, asset_id, target_asset_id, trigger_kind, trigger_value, params)
        values (c.id, base, 'transfer', bond1.id, bobbond.id, 'tax_year', 2027, '{"amount":"all","method":"surrender"}');
      elsif check_ = 'assign-same' then
        insert into public.scenario_events (case_id, scenario_id, event_type, asset_id, target_asset_id, trigger_kind, trigger_value, params)
        values (c.id, plan.id, 'transfer', bobbond.id, bobnew2.id, 'tax_year', 2027, '{"amount":"all","method":"assign_to_spouse"}');
      elsif check_ = 'assign-old-bond' then
        insert into public.scenario_events (case_id, scenario_id, event_type, asset_id, target_asset_id, trigger_kind, trigger_value, params)
        values (c.id, base, 'transfer', bond1.id, bobbond.id, 'tax_year', 2027, '{"amount":"all","method":"assign_to_spouse"}');
      elsif check_ = 'assign-non-client' then
        insert into public.scenario_events (case_id, scenario_id, event_type, asset_id, target_asset_id, trigger_kind, trigger_value, params)
        values (c.id, plan.id, 'transfer', bond1.id, carolnew.id, 'tax_year', 2027, '{"amount":"all","method":"assign_to_spouse"}');
      elsif check_ = 'assign-twice' then
        insert into public.scenario_events (case_id, scenario_id, event_type, asset_id, target_asset_id, trigger_kind, trigger_value, params)
        values (c.id, plan.id, 'transfer', bond2.id, bobnew.id, 'tax_year', 2028, '{"amount":"all","method":"assign_to_spouse"}');
      elsif check_ = 'segments' then
        insert into public.scenario_events (case_id, scenario_id, event_type, asset_id, target_asset_id, trigger_kind, trigger_value, params)
        values (c.id, base, 'transfer', bond1.id, bond2.id, 'tax_year', 2028, '{"amount":"all","method":"surrender","segments":1.5}');
      else
        insert into public.scenario_events (case_id, scenario_id, event_type, asset_id, target_asset_id, trigger_kind, trigger_value, params)
        values (c.id, base, 'transfer', bond1.id, bond2.id, 'tax_year', 2028, '{"amount":"all","method":"gift"}');
      end if;
      set constraints all immediate;
      raise exception 'FAIL: a transfer refused for % was saved', check_;
    exception when check_violation then
      if sqlerrm not like ('%scenario_events_transfer_' || (case
          when check_ in ('cash-shares', 'cash-isa-owner', 'surrender-owners') then 'owners'
          when check_ like 'assign-%' then 'assign'
          when check_ = 'bond-part' then 'bond_all'
          when check_ in ('segments', 'method') then check_
          else 'kind' end) || '%') then raise; end if;
    end;
    set constraints all deferred;
  end loop;
end $$;

select 'cash and bond transfers tests: ALL PASSED' as result;

rollback;
