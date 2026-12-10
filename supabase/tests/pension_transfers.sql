-- FAT-173: pension transfers, a scenario event (`transfer`) from one plan (asset_id) to another (target_asset_id): an
-- existing plan or one the scenario creates, of the same person. Copied by duplicate_scenario and clone_case, and gone
-- when either plan goes. Also a DC pension's guaranteed annuity rate.
-- Run against DEV only: pnpm db:test. One transaction, rolled back at the end. Failed assertions raise and abort.
-- The transfer rules are deferred to commit, so checks run `set constraints all immediate` to see them now.

begin;

insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-a000-0000000000f2', 'pension-transfers-test@example.invalid', 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000f2","role":"authenticated"}', true);

insert into public.clients (id, name) values ('96000000-0000-4000-a000-000000000021', 'Pension transfers household');
insert into public.people (id, client_id, first_name, is_client, date_of_birth, sex) values
  ('97000000-0000-4000-a000-000000000041', '96000000-0000-4000-a000-000000000021', 'Ann', true, '1970-06-15', 'female'),
  ('97000000-0000-4000-a000-000000000042', '96000000-0000-4000-a000-000000000021', 'Bob', true, '1968-02-01', 'male');

do $$
declare
  c      public.cases;
  c2     public.cases;
  base   uuid;
  cons   public.scenarios;
  other  public.scenarios;
  cons2  public.scenarios;
  ann    constant uuid := '97000000-0000-4000-a000-000000000041';
  bob    constant uuid := '97000000-0000-4000-a000-000000000042';
  asset  jsonb;
  old    public.assets;
  main   public.assets;
  sipp   public.assets;
  bobs   public.assets;
  cash   public.assets;
  theirs public.assets;
  copy   public.assets;
  ev     public.scenario_events;
  n      integer;
  all_   constant jsonb := '{"amount":"all"}';

  -- a transfer that must be refused with this constraint
  procedure_check text;
begin
  c := public.create_case('96000000-0000-4000-a000-000000000021', 'Model 2026', '2026-12-01', 2026::smallint);
  select id into base from public.scenarios where case_id = c.id and is_base;
  insert into public.scenarios (case_id, name, is_base, sort_order) values (c.id, 'Consolidate', false, 1) returning * into cons;
  insert into public.scenarios (case_id, name, is_base, sort_order) values (c.id, 'Other', false, 2) returning * into other;
  asset := jsonb_build_object('case_id', c.id, 'client_id', c.client_id, 'value_as_at', '2026-11-01');

  old  := public.save_dc_pension(null, asset || jsonb_build_object('name', 'Old plan', 'current_value', 40000), ann,
            jsonb_build_object('tfc_rate', 0.4, 'has_guaranteed_annuity_rate', true));
  main := public.save_dc_pension(null, asset || jsonb_build_object('name', 'Main plan', 'current_value', 100000), ann, '{}'::jsonb);
  sipp := public.save_dc_pension(null, asset || jsonb_build_object('name', 'New SIPP', 'current_value', 0, 'scenario_id', cons.id), ann, '{}'::jsonb);
  bobs := public.save_dc_pension(null, asset || jsonb_build_object('name', 'Bob''s plan', 'current_value', 50000), bob, '{}'::jsonb);
  theirs := public.save_dc_pension(null, asset || jsonb_build_object('name', 'Other SIPP', 'current_value', 0, 'scenario_id', other.id), ann, '{}'::jsonb);
  cash := public.save_cash_account(null, asset || jsonb_build_object('name', 'Saver', 'current_value', 1000),
            jsonb_build_array(jsonb_build_object('person_id', ann, 'share', 1)), '{}'::jsonb);
  set constraints all immediate;
  set constraints all deferred;

  -- a guaranteed annuity rate is kept; false by default
  if not (select has_guaranteed_annuity_rate from public.dc_pension_details where asset_id = old.id) then raise exception 'FAIL: the guaranteed annuity rate wasn''t saved'; end if;
  if (select has_guaranteed_annuity_rate from public.dc_pension_details where asset_id = main.id) then raise exception 'FAIL: a guaranteed annuity rate by default'; end if;

  -- into an existing plan, and into the scenario's new plan (with a block transfer)
  insert into public.scenario_events (case_id, scenario_id, event_type, asset_id, target_asset_id, trigger_kind, trigger_value, params)
  values (c.id, base, 'transfer', old.id, main.id, 'tax_year', 2027, all_);
  insert into public.scenario_events (case_id, scenario_id, event_type, asset_id, target_asset_id, trigger_kind, trigger_value, params)
  values (c.id, cons.id, 'transfer', old.id, sipp.id, 'tax_year', 2027, '{"amount":"all","blockTransfer":true}') returning * into ev;
  insert into public.scenario_events (case_id, scenario_id, event_type, asset_id, target_asset_id, trigger_kind, trigger_value, params)
  values (c.id, cons.id, 'transfer', main.id, sipp.id, 'tax_year', 2028, '{"amount":20000}');
  set constraints all immediate;
  set constraints all deferred;

  -- refused: no target, into itself, an amount of 0, a column of another event type
  begin
    insert into public.scenario_events (case_id, scenario_id, event_type, asset_id, trigger_kind, trigger_value, params)
    values (c.id, base, 'transfer', old.id, 'tax_year', 2027, all_);
    raise exception 'FAIL: a transfer with no target';
  exception when check_violation then
    if sqlerrm not like '%scenario_events_transfer%' then raise; end if;
  end;
  begin
    insert into public.scenario_events (case_id, scenario_id, event_type, asset_id, target_asset_id, trigger_kind, trigger_value, params)
    values (c.id, base, 'transfer', old.id, old.id, 'tax_year', 2027, all_);
    raise exception 'FAIL: a transfer into itself';
  exception when check_violation then
    if sqlerrm not like '%scenario_events_transfer%' then raise; end if;
  end;
  begin
    insert into public.scenario_events (case_id, scenario_id, event_type, asset_id, target_asset_id, trigger_kind, trigger_value, params)
    values (c.id, base, 'transfer', old.id, main.id, 'tax_year', 2027, '{"amount":0}');
    raise exception 'FAIL: a transfer of nothing';
  exception when check_violation then
    if sqlerrm not like '%scenario_events_transfer%' then raise; end if;
  end;
  begin
    insert into public.scenario_events (case_id, scenario_id, event_type, asset_id, dc_pension_id, trigger_kind, trigger_value, params)
    values (c.id, base, 'dc_drawdown', old.id, old.id, 'age', 60, '{}');
    raise exception 'FAIL: asset_id on another event type';
  exception when check_violation then
    if sqlerrm not like '%scenario_events_asset_only%' then raise; end if;
  end;

  -- refused at commit: another person's pot, not a pension, another scenario's plan, a block transfer into a case plan
  foreach procedure_check in array array['holder', 'kind', 'scenario', 'block'] loop
    begin
      if procedure_check = 'holder' then
        insert into public.scenario_events (case_id, scenario_id, event_type, asset_id, target_asset_id, trigger_kind, trigger_value, params)
        values (c.id, base, 'transfer', old.id, bobs.id, 'tax_year', 2027, all_);
      elsif procedure_check = 'kind' then
        insert into public.scenario_events (case_id, scenario_id, event_type, asset_id, target_asset_id, trigger_kind, trigger_value, params)
        values (c.id, base, 'transfer', cash.id, main.id, 'tax_year', 2027, all_);
      elsif procedure_check = 'scenario' then
        insert into public.scenario_events (case_id, scenario_id, event_type, asset_id, target_asset_id, trigger_kind, trigger_value, params)
        values (c.id, cons.id, 'transfer', old.id, theirs.id, 'tax_year', 2027, all_);
      else
        insert into public.scenario_events (case_id, scenario_id, event_type, asset_id, target_asset_id, trigger_kind, trigger_value, params)
        values (c.id, base, 'transfer', old.id, main.id, 'tax_year', 2027, '{"amount":"all","blockTransfer":true}');
      end if;
      set constraints all immediate;
      raise exception 'FAIL: a transfer refused for its % was saved', procedure_check;
    exception when check_violation then
      if sqlerrm not like ('%scenario_events_transfer_' || (case procedure_check when 'holder' then 'pot_holder' else procedure_check end) || '%') then raise; end if;
    end;
    set constraints all deferred;
  end loop;

  -- duplicating the scenario points its transfers at the copied plan
  cons2 := public.duplicate_scenario(cons.id, 'Consolidate (copy)');
  select * into copy from public.assets where scenario_id = cons2.id and name = 'New SIPP';
  select count(*) into n from public.scenario_events where scenario_id = cons2.id and event_type = 'transfer' and target_asset_id = copy.id;
  if n <> 2 then raise exception 'FAIL: the copied transfers don''t go to the copied SIPP (%)', n; end if;
  set constraints all immediate;
  set constraints all deferred;

  -- cloning the case copies the transfers, pointing at the cloned plans
  c2 := public.clone_case(c.id, 'Model 2027', '2027-11-15', 2027::smallint);
  select count(*) into n from public.scenario_events e
    join public.assets s on s.id = e.asset_id and s.case_id = c2.id
    join public.assets t on t.id = e.target_asset_id and t.case_id = c2.id
  where e.case_id = c2.id and e.event_type = 'transfer';
  if n <> 5 then raise exception 'FAIL: clone_case copied % transfers, not 5', n; end if;
  if not (select has_guaranteed_annuity_rate from public.dc_pension_details d join public.assets a on a.id = d.asset_id where a.case_id = c2.id and a.name = 'Old plan') then
    raise exception 'FAIL: clone_case lost the guaranteed annuity rate';
  end if;
  set constraints all immediate;
  set constraints all deferred;

  -- deleting the receiving plan deletes the transfers into it
  delete from public.assets where id = sipp.id;
  if exists (select 1 from public.scenario_events where target_asset_id = sipp.id) then raise exception 'FAIL: a transfer outlived its receiving plan'; end if;
  delete from public.assets where id = old.id;
  if exists (select 1 from public.scenario_events where asset_id = old.id) then raise exception 'FAIL: a transfer outlived its source'; end if;
  set constraints all immediate;

end;
$$;

reset role;
select 'pension transfers tests: ALL PASSED' as result;

rollback;
