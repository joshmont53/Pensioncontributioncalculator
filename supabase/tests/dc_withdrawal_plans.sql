-- FAT-68: DC pension withdrawal plans in scenario_events. Run against DEV only: pnpm db:test
-- One transaction, rolled back at the end. Failed assertions raise and abort.

begin;

insert into auth.users (id, email, aud, role)
values ('00000000-0000-4000-a000-0000000000e1', 'plans-test-a@example.invalid', 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000e1","role":"authenticated"}', true);

insert into public.clients (id, name) values ('92000000-0000-4000-a000-000000000001', 'Household one');
insert into public.people (id, client_id, first_name, is_client, date_of_birth, sex) values
  ('93000000-0000-4000-a000-000000000001', '92000000-0000-4000-a000-000000000001', 'Ann', true, '1970-06-15', 'female');

do $$
declare
  c      public.cases;
  other  public.cases;
  c2     public.cases;
  ann    constant uuid := '93000000-0000-4000-a000-000000000001';
  base   uuid;
  early  public.scenarios;
  copy   public.scenarios;
  pot    public.assets;
  pot2   public.assets;
  far    public.assets;
  sp     public.state_pensions;
  ev     public.scenario_events;
  n      int;
begin
  c := public.create_case('92000000-0000-4000-a000-000000000001', 'Model 2026', '2026-12-01', 2026::smallint);
  other := public.create_case('92000000-0000-4000-a000-000000000001', 'Other case', '2026-12-01', 2026::smallint);
  select id into base from public.scenarios where case_id = c.id and is_base;
  insert into public.scenarios (case_id, name, is_base, sort_order) values (c.id, 'Retire early', false, 1) returning * into early;

  pot := public.save_dc_pension(null,
    jsonb_build_object('case_id', c.id, 'client_id', c.client_id, 'name', 'Acme SIPP', 'current_value', 250000, 'value_as_at', '2026-11-01'), ann, '{}'::jsonb);
  pot2 := public.save_dc_pension(null,
    jsonb_build_object('case_id', c.id, 'client_id', c.client_id, 'name', 'Workplace', 'current_value', 80000, 'value_as_at', '2026-11-01'), ann, '{}'::jsonb);
  far := public.save_dc_pension(null,
    jsonb_build_object('case_id', other.id, 'client_id', other.client_id, 'name', 'Elsewhere', 'current_value', 1000, 'value_as_at', '2026-11-01'), ann, '{}'::jsonb);
  insert into public.state_pensions (case_id, client_id, person_id, qualifying_years, qualifying_years_as_at)
  values (c.id, c.client_id, ann, 30, '2026-11-01') returning * into sp;
  set constraints all immediate;
  set constraints all deferred;

  -- plans in the base scenario too, several per pot
  insert into public.scenario_events (case_id, scenario_id, event_type, person_id, dc_pension_id, trigger_kind, trigger_value, params)
  values (c.id, base, 'dc_tfc_only', ann, pot.id, 'age', 57, '{"crystallise": "all", "crystalliseAmount": null}') returning * into ev;
  if ev.owner_id <> '00000000-0000-4000-a000-0000000000e1' then raise exception 'FAIL: owner_id not defaulted'; end if;
  insert into public.scenario_events (case_id, scenario_id, event_type, person_id, dc_pension_id, trigger_kind, trigger_value, params)
  values (c.id, base, 'dc_drawdown', ann, pot.id, 'age', 60, '{}'),
         (c.id, base, 'dc_ufpls', ann, pot2.id, 'age', 60, '{}'),
         (c.id, early.id, 'dc_ufpls', ann, pot2.id, 'age', 58, '{}');

  -- a plan names its pot, and only that, and starts at an age
  begin
    insert into public.scenario_events (case_id, scenario_id, event_type, dc_pension_id, params) values (c.id, base, 'dc_ufpls', pot.id, '{}');
    raise exception 'FAIL: plan with no age';
  exception when check_violation then null;
  end;
  begin
    insert into public.scenario_events (case_id, scenario_id, event_type, trigger_kind, trigger_value, params) values (c.id, base, 'dc_ufpls', 'age', 60, '{}');
    raise exception 'FAIL: plan with no pot';
  exception when check_violation then null;
  end;
  begin
    insert into public.scenario_events (case_id, scenario_id, event_type, dc_pension_id, state_pension_id, trigger_kind, trigger_value, params)
    values (c.id, base, 'dc_ufpls', pot.id, sp.id, 'age', 60, '{}');
    raise exception 'FAIL: plan naming a State Pension too';
  exception when check_violation then null;
  end;
  begin
    insert into public.scenario_events (case_id, scenario_id, event_type, dc_pension_id, trigger_kind, trigger_value, params) values (c.id, base, 'dc_ufpls', pot.id, 'tax_year', 2030, '{}');
    raise exception 'FAIL: plan starting in a tax year';
  exception when check_violation then null;
  end;
  begin
    insert into public.scenario_events (case_id, scenario_id, event_type, dc_pension_id, trigger_kind, trigger_value, params) values (c.id, base, 'dc_ufpls', pot.id, 'age', 39, '{}');
    raise exception 'FAIL: plan at 39';
  exception when check_violation then null;
  end;
  -- a pension choice can't name a pot
  begin
    insert into public.scenario_events (case_id, scenario_id, event_type, state_pension_id, dc_pension_id, params) values (c.id, early.id, 'defer_state_pension', sp.id, pot.id, '{}');
    raise exception 'FAIL: State Pension choice naming a pot';
  exception when check_violation then null;
  end;
  -- the pot must be in the plan's case, and a DC pension
  begin
    insert into public.scenario_events (case_id, scenario_id, event_type, dc_pension_id, trigger_kind, trigger_value, params) values (c.id, base, 'dc_ufpls', far.id, 'age', 60, '{}');
    raise exception 'FAIL: pot from another case';
  exception when foreign_key_violation then null;
  end;
  begin
    insert into public.scenario_events (case_id, scenario_id, event_type, dc_pension_id, trigger_kind, trigger_value, params) values (c.id, base, 'dc_ufpls', sp.id, 'age', 60, '{}');
    raise exception 'FAIL: plan on something that isn''t a DC pension';
  exception when foreign_key_violation then null;
  end;

  -- duplicating a scenario copies its plans
  copy := public.duplicate_scenario(early.id, 'Copy');
  if (select count(*) from public.scenario_events where scenario_id = copy.id and dc_pension_id = pot2.id and trigger_value = 58) <> 1 then
    raise exception 'FAIL: duplicate_scenario didn''t copy the plan';
  end if;

  -- cloning the case copies each pot's plans, pointed at the copied pots and scenarios
  c2 := public.clone_case(c.id, 'Model 2027', '2027-12-01', 2027::smallint);
  set constraints all immediate;
  set constraints all deferred;
  select count(*) into n
  from public.scenario_events e
  join public.assets a on a.id = e.dc_pension_id and a.case_id = c2.id
  join public.scenarios s on s.id = e.scenario_id and s.case_id = c2.id
  where e.case_id = c2.id;
  if n <> 5 then raise exception 'FAIL: clone_case copied % plans, expected 5', n; end if;
  if (select count(*) from public.scenario_events e join public.assets a on a.id = e.dc_pension_id
      where e.case_id = c2.id and a.name = 'Acme SIPP' and e.event_type = 'dc_tfc_only' and e.params ->> 'crystallise' = 'all') <> 1 then
    raise exception 'FAIL: clone_case didn''t keep the plan''s pot or params';
  end if;

  -- deleting a pot deletes its plans
  delete from public.assets where id = pot.id;
  set constraints all immediate;
  set constraints all deferred;
  if exists (select 1 from public.scenario_events where dc_pension_id = pot.id) then raise exception 'FAIL: plans left after the pot was deleted'; end if;
end;
$$;

reset role;
select 'dc_withdrawal_plans tests: ALL PASSED' as result;

rollback;
