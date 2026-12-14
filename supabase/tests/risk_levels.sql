-- FAT-171: risk levels on investments and DC pensions, and each client's attitude to risk.
-- Run against DEV only: pnpm db:test. One transaction, rolled back at the end. Failed assertions raise and abort.

begin;

insert into auth.users (id, email, aud, role)
values ('00000000-0000-4000-a000-0000000001b1', 'risk-test-a@example.invalid', 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000001b1","role":"authenticated"}', true);

insert into public.clients (id, name) values ('92000000-0000-4000-a000-0000000001b1', 'Household one');
insert into public.people (id, client_id, first_name, is_client, date_of_birth, sex) values
  ('93000000-0000-4000-a000-0000000001b1', '92000000-0000-4000-a000-0000000001b1', 'Ann', true, '1970-06-15', 'female');

do $$
declare
  c     public.cases;
  c2    public.cases;
  alt   public.scenarios;
  dup   public.scenarios;
  ann   constant uuid := '93000000-0000-4000-a000-0000000001b1';
  pot   public.assets;
  isa   public.assets;
  plan  public.assets;
  bond  public.assets;
  cash  public.assets;
  asset jsonb;
  owners jsonb;
begin
  if exists (select 1 from public.asset_types where code in ('dc_pension', 'gia', 'isa', 'lisa', 'vct', 'eis', 'seis') and default_growth_key is not null)
     or (select default_growth_key from public.asset_types where code = 'onshore_bond') is distinct from 'economic.investmentReturn' then
    raise exception 'FAIL: growth settings of the asset types';
  end if;

  c := public.create_case('92000000-0000-4000-a000-0000000001b1', 'Model 2026', '2026-12-01', 2026::smallint);
  asset := jsonb_build_object('case_id', c.id, 'client_id', c.client_id, 'value_as_at', '2026-11-01');
  owners := jsonb_build_array(jsonb_build_object('person_id', ann, 'share', 1));

  -- a pension and an ISA with no level given are Balanced; a level given is kept, and replaced on save
  pot := public.save_dc_pension(null, asset || jsonb_build_object('name', 'Workplace pension', 'current_value', 150000), ann, '{}'::jsonb);
  if pot.risk_level <> 4 then raise exception 'FAIL: a pension with no level isn''t 4'; end if;
  pot := public.save_dc_pension(pot.id, asset || jsonb_build_object('name', 'Workplace pension', 'current_value', 150000, 'risk_level', 6), ann, '{}'::jsonb);
  if pot.risk_level <> 6 then raise exception 'FAIL: the pension''s level isn''t saved'; end if;
  isa := public.save_investment(null, asset || jsonb_build_object('name', 'ISA', 'current_value', 30000, 'risk_level', 5), owners,
    jsonb_build_object('wrapper', 'isa', 'base_cost', 0));
  if isa.risk_level <> 5 then raise exception 'FAIL: the ISA''s level isn''t saved'; end if;
  isa := public.save_investment(isa.id, asset || jsonb_build_object('name', 'ISA', 'current_value', 30000), owners, jsonb_build_object('base_cost', 0));
  if isa.risk_level <> 4 then raise exception 'FAIL: an investment saved with no level isn''t 4'; end if;
  set constraints all immediate;
  set constraints all deferred;

  -- only from 1 to 7, and only on investments and DC pensions
  begin
    perform public.save_dc_pension(pot.id, asset || jsonb_build_object('name', 'Workplace pension', 'current_value', 150000, 'risk_level', 8), ann, '{}'::jsonb);
    raise exception 'FAIL: level 8 accepted';
  exception when check_violation then null;
  end;
  bond := public.save_bond(null, asset || jsonb_build_object('name', 'Onshore bond', 'current_value', 50000), owners,
    jsonb_build_object('wrapper', 'onshore_bond'), jsonb_build_array(jsonb_build_object('premium_date', '2020-05-01', 'amount', 40000, 'segments', 10)));
  if bond.risk_level is not null then raise exception 'FAIL: a bond has a risk level'; end if;
  begin
    update public.assets set risk_level = 3 where id = bond.id;
    raise exception 'FAIL: a bond took a risk level';
  exception when check_violation then null;
  end;
  begin
    update public.assets set risk_level = null where id = pot.id;
    raise exception 'FAIL: a pension lost its risk level';
  exception when check_violation then null;
  end;
  -- inserted directly, an investment or DC pension is still Balanced
  insert into public.assets (case_id, client_id, category, asset_type, name, current_value, value_as_at)
  values (c.id, c.client_id, 'investment', 'gia', 'Direct', 1, '2026-11-01') returning * into plan;
  if plan.risk_level <> 4 then raise exception 'FAIL: a directly inserted investment isn''t 4'; end if;
  delete from public.assets where id = plan.id;
  cash := public.save_cash_account(null, asset || jsonb_build_object('name', 'Savings', 'current_value', 10000), owners, '{}'::jsonb);
  if cash.risk_level is not null then raise exception 'FAIL: a cash account has a risk level'; end if;
  set constraints all immediate;
  set constraints all deferred;

  -- the attitude to risk: 1 to 7, or not recorded
  insert into public.case_person_profiles (case_id, client_id, person_id, attitude_to_risk) values (c.id, c.client_id, ann, 4);
  begin
    update public.case_person_profiles set attitude_to_risk = 0 where case_id = c.id and person_id = ann;
    raise exception 'FAIL: attitude 0 accepted';
  exception when check_violation then null;
  end;

  -- a scenario's own plan keeps its level when the scenario is duplicated
  insert into public.scenarios (case_id, name, is_base, sort_order) values (c.id, 'Consolidate', false, 1) returning * into alt;
  plan := public.save_dc_pension(null, asset || jsonb_build_object('name', 'New SIPP', 'current_value', 0, 'scenario_id', alt.id, 'risk_level', 3), ann, '{}'::jsonb);
  set constraints all immediate;
  set constraints all deferred;
  dup := public.duplicate_scenario(alt.id, 'Consolidate (copy)');
  if (select risk_level from public.assets where scenario_id = dup.id) is distinct from 3::smallint then
    raise exception 'FAIL: duplicate_scenario didn''t copy the plan''s level';
  end if;

  -- clone_case copies the levels and the attitude
  c2 := public.clone_case(c.id, 'Model 2027', '2027-11-15', 2027::smallint);
  if (select risk_level from public.assets where case_id = c2.id and name = 'Workplace pension') is distinct from 6::smallint
     or (select risk_level from public.assets where case_id = c2.id and name = 'ISA') is distinct from 4::smallint
     or (select risk_level from public.assets where case_id = c2.id and name = 'Onshore bond') is not null then
    raise exception 'FAIL: clone_case didn''t copy the levels';
  end if;
  if (select attitude_to_risk from public.case_person_profiles where case_id = c2.id and person_id = ann) is distinct from 4::smallint then
    raise exception 'FAIL: clone_case didn''t copy the attitude to risk';
  end if;
end;
$$;

reset role;
select 'risk levels tests: ALL PASSED' as result;

rollback;
