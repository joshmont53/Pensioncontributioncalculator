-- FAT-172: plans a scenario creates (assets.scenario_id). They start at nil, belong to one scenario of the same case,
-- are copied by duplicate_scenario and clone_case, and go when their scenario is deleted.
-- Run against DEV only: pnpm db:test. One transaction, rolled back at the end. Failed assertions raise and abort.
-- The cross-table asset rules are deferred to commit, so checks run `set constraints all immediate` to see them now.

begin;

insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-a000-0000000000f1', 'scenario-plans-test@example.invalid', 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000f1","role":"authenticated"}', true);

insert into public.clients (id, name) values ('96000000-0000-4000-a000-000000000011', 'Scenario plans household');
insert into public.people (id, client_id, first_name, is_client, date_of_birth, sex) values
  ('97000000-0000-4000-a000-000000000031', '96000000-0000-4000-a000-000000000011', 'Ann', true, '1970-06-15', 'female');

do $$
declare
  c       public.cases;
  other   public.cases;
  c2      public.cases;
  base    uuid;
  cons    public.scenarios;
  cons2   public.scenarios;
  otherb  uuid;
  ann     constant uuid := '97000000-0000-4000-a000-000000000031';
  asset   jsonb;
  sipp    public.assets;
  copy    public.assets;
  n       integer;
begin
  c := public.create_case('96000000-0000-4000-a000-000000000011', 'Model 2026', '2026-12-01', 2026::smallint);
  select id into base from public.scenarios where case_id = c.id and is_base;
  insert into public.scenarios (case_id, name, is_base, sort_order) values (c.id, 'Consolidate', false, 1) returning * into cons;
  asset := jsonb_build_object('case_id', c.id, 'client_id', c.client_id, 'value_as_at', '2026-11-01');

  -- a new SIPP in the Consolidate scenario, at nil
  sipp := public.save_dc_pension(null, asset || jsonb_build_object('name', 'New SIPP', 'current_value', 0, 'scenario_id', cons.id, 'annual_charge', 0.0045), ann,
    jsonb_build_object('pension_type', 'sipp'));
  set constraints all immediate;
  set constraints all deferred;
  if sipp.scenario_id is distinct from cons.id then raise exception 'FAIL: the SIPP isn''t the scenario''s'; end if;

  -- it starts at nil
  begin
    perform public.save_dc_pension(null, asset || jsonb_build_object('name', 'Funded', 'current_value', 100, 'scenario_id', cons.id), ann, '{}'::jsonb);
    set constraints all immediate;
    raise exception 'FAIL: a scenario plan with a value';
  exception when check_violation then
    if sqlerrm not like '%assets_scenario_plan_nil%' then raise; end if;
  end;
  set constraints all deferred;

  -- its scenario can't change
  begin
    update public.assets set scenario_id = base where id = sipp.id;
    raise exception 'FAIL: moved to another scenario';
  exception when check_violation then
    if sqlerrm not like '%assets_scenario_fixed%' then raise; end if;
  end;

  -- a scenario of another case
  other := public.create_case('96000000-0000-4000-a000-000000000011', 'Other', '2026-12-01', 2026::smallint);
  select id into otherb from public.scenarios where case_id = other.id and is_base;
  begin
    perform public.save_dc_pension(null, asset || jsonb_build_object('name', 'Elsewhere', 'current_value', 0, 'scenario_id', otherb), ann, '{}'::jsonb);
    raise exception 'FAIL: a plan in another case''s scenario';
  exception when foreign_key_violation then null;
  end;

  -- no VCT, EIS or SEIS
  begin
    perform public.save_investment(null, asset || jsonb_build_object('name', 'New VCT', 'current_value', 0, 'scenario_id', cons.id),
      jsonb_build_array(jsonb_build_object('person_id', ann, 'share', 1)), jsonb_build_object('wrapper', 'vct', 'base_cost', 0));
    set constraints all immediate;
    raise exception 'FAIL: a VCT in a scenario';
  exception when check_violation then
    if sqlerrm not like '%assets_scenario_plan_kind%' then raise; end if;
  end;
  set constraints all deferred;

  -- a new GIA has no base cost
  begin
    perform public.save_investment(null, asset || jsonb_build_object('name', 'New GIA', 'current_value', 0, 'scenario_id', cons.id),
      jsonb_build_array(jsonb_build_object('person_id', ann, 'share', 1)), jsonb_build_object('wrapper', 'gia', 'base_cost', 500));
    set constraints all immediate;
    raise exception 'FAIL: a scenario GIA with a base cost';
  exception when check_violation then
    if sqlerrm not like '%assets_scenario_plan_nil%' then raise; end if;
  end;
  set constraints all deferred;
  perform public.save_investment(null, asset || jsonb_build_object('name', 'New ISA', 'current_value', 0, 'scenario_id', cons.id),
    jsonb_build_array(jsonb_build_object('person_id', ann, 'share', 1)), jsonb_build_object('wrapper', 'isa', 'base_cost', 0));
  perform public.save_cash_account(null, asset || jsonb_build_object('name', 'New saver', 'current_value', 0, 'scenario_id', cons.id),
    jsonb_build_array(jsonb_build_object('person_id', ann, 'share', 1)), jsonb_build_object('interest_rate', 0.04));

  -- a new bond has no premiums (its money comes from a transfer), but a bond in the case's facts still needs one
  perform public.save_bond(null, asset || jsonb_build_object('name', 'New bond', 'current_value', 0, 'scenario_id', cons.id),
    jsonb_build_array(jsonb_build_object('person_id', ann, 'share', 1)), jsonb_build_object('wrapper', 'onshore_bond'), '[]'::jsonb);
  set constraints all immediate;
  set constraints all deferred;
  begin
    perform public.save_bond(null, asset || jsonb_build_object('name', 'Funded bond', 'current_value', 0, 'scenario_id', cons.id),
      jsonb_build_array(jsonb_build_object('person_id', ann, 'share', 1)), jsonb_build_object('wrapper', 'onshore_bond'),
      jsonb_build_array(jsonb_build_object('premium_date', '2020-01-01', 'amount', 1000, 'segments', 1)));
    set constraints all immediate;
    raise exception 'FAIL: a scenario bond with premiums';
  exception when check_violation then
    if sqlerrm not like '%assets_scenario_plan_nil%' then raise; end if;
  end;
  set constraints all deferred;

  -- a contribution and a withdrawal plan on the new SIPP
  insert into public.contributions (case_id, client_id, person_id, asset_id, method, employee_basis, employee_value, employee_amount_is_net, frequency)
  values (c.id, c.client_id, ann, sipp.id, 'relief_at_source', 'amount', 100, true, 'monthly');
  insert into public.scenario_events (case_id, scenario_id, event_type, person_id, dc_pension_id, trigger_kind, trigger_value, params)
  values (c.id, cons.id, 'dc_drawdown', ann, sipp.id, 'age', 60, '{}');
  set constraints all immediate;
  set constraints all deferred;

  -- duplicating the scenario copies its plans, and its decisions and contributions follow the copies
  cons2 := public.duplicate_scenario(cons.id, 'Consolidate (copy)');
  select * into copy from public.assets where scenario_id = cons2.id and name = 'New SIPP';
  if not found then raise exception 'FAIL: duplicate_scenario didn''t copy the SIPP'; end if;
  if copy.annual_charge <> 0.0045 or not exists (select 1 from public.dc_pension_details where asset_id = copy.id and pension_type = 'sipp') then
    raise exception 'FAIL: the copied SIPP lost its details';
  end if;
  if (select count(*) from public.assets where scenario_id = cons2.id) <> 4 then raise exception 'FAIL: not every plan copied'; end if;
  if not exists (select 1 from public.scenario_events where scenario_id = cons2.id and dc_pension_id = copy.id) then
    raise exception 'FAIL: the copied withdrawal plan doesn''t use the copied SIPP';
  end if;
  if exists (select 1 from public.scenario_events where scenario_id = cons2.id and dc_pension_id = sipp.id) then
    raise exception 'FAIL: the copy''s withdrawal plan still uses the original SIPP';
  end if;
  if not exists (select 1 from public.contributions where asset_id = copy.id and employee_value = 100) then
    raise exception 'FAIL: the contribution wasn''t copied to the copied SIPP';
  end if;
  if (select count(*) from public.contributions where asset_id = sipp.id) <> 1 then raise exception 'FAIL: the original contribution changed'; end if;
  set constraints all immediate;
  set constraints all deferred;

  -- cloning the case keeps each plan with its scenario's copy
  c2 := public.clone_case(c.id, 'Model 2027', '2027-11-15', 2027::smallint);
  select count(*) into n from public.assets a join public.scenarios s on s.id = a.scenario_id
  where a.case_id = c2.id and s.case_id = c2.id and s.name = 'Consolidate' and a.name = 'New SIPP';
  if n <> 1 then raise exception 'FAIL: clone_case didn''t keep the SIPP with the cloned scenario (%)', n; end if;
  if exists (select 1 from public.assets a where a.case_id = c2.id and a.scenario_id is not null
             and not exists (select 1 from public.scenarios s where s.id = a.scenario_id and s.case_id = c2.id)) then
    raise exception 'FAIL: a cloned plan points at the source case''s scenario';
  end if;
  if not exists (select 1 from public.contributions co join public.assets a on a.id = co.asset_id
                 join public.scenarios s on s.id = a.scenario_id where co.case_id = c2.id and s.name = 'Consolidate') then
    raise exception 'FAIL: clone_case didn''t copy the contribution to the scenario plan';
  end if;
  set constraints all immediate;
  set constraints all deferred;

  -- an archived scenario isn't cloned, and nor are its plans or their contributions
  update public.scenarios set archived_at = now() where id = cons2.id;
  c2 := public.clone_case(c.id, 'Model 2028', '2028-11-15', 2028::smallint);
  if exists (select 1 from public.assets where case_id = c2.id and name = 'New SIPP' and scenario_id is null) then
    raise exception 'FAIL: an archived scenario''s plan became a case fact';
  end if;
  if (select count(*) from public.assets where case_id = c2.id and name = 'New SIPP') <> 1 then
    raise exception 'FAIL: an archived scenario''s plan was cloned';
  end if;
  set constraints all immediate;
  set constraints all deferred;

  -- deleting the scenario deletes its plans, and what pointed at them
  delete from public.scenarios where id = cons.id;
  if exists (select 1 from public.assets where id = sipp.id) then raise exception 'FAIL: the SIPP outlived its scenario'; end if;
  if exists (select 1 from public.contributions where asset_id = sipp.id) then raise exception 'FAIL: the contribution outlived the SIPP'; end if;
  set constraints all immediate;

end;
$$;

reset role;
select 'scenario plans tests: ALL PASSED' as result;

rollback;
