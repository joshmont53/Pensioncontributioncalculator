-- FAT-160: small pot lump sum plans in scenario_events, and the count of small
-- pots taken before the case. Run against DEV only: pnpm db:test
-- One transaction, rolled back at the end. Failed assertions raise and abort.

begin;

insert into auth.users (id, email, aud, role)
values ('00000000-0000-4000-a000-0000000000f1', 'small-pots-test-a@example.invalid', 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000f1","role":"authenticated"}', true);

insert into public.clients (id, name) values ('96000000-0000-4000-a000-000000000001', 'Household one');
insert into public.people (id, client_id, first_name, is_client, date_of_birth, sex) values
  ('97000000-0000-4000-a000-000000000001', '96000000-0000-4000-a000-000000000001', 'Ann', true, '1966-04-06', 'female');

do $$
declare
  c     public.cases;
  c2    public.cases;
  ann   constant uuid := '97000000-0000-4000-a000-000000000001';
  base  uuid;
  early public.scenarios;
  copy  public.scenarios;
  pot   public.assets;
  p     public.case_person_profiles;
  n     int;
begin
  c := public.create_case('96000000-0000-4000-a000-000000000001', 'Model 2026', '2026-12-01', 2026::smallint);
  select id into base from public.scenarios where case_id = c.id and is_base;
  insert into public.scenarios (case_id, name, is_base, sort_order) values (c.id, 'Retire early', false, 1) returning * into early;
  pot := public.save_dc_pension(null,
    jsonb_build_object('case_id', c.id, 'client_id', c.client_id, 'name', 'Old pot', 'current_value', 8000, 'value_as_at', '2026-11-01'), ann, '{}'::jsonb);

  -- a small pot plan: the pot and an age, no params
  insert into public.scenario_events (case_id, scenario_id, event_type, person_id, dc_pension_id, trigger_kind, trigger_value, params)
  values (c.id, base, 'dc_small_pot', ann, pot.id, 'age', 60, '{}');
  begin
    insert into public.scenario_events (case_id, scenario_id, event_type, person_id, dc_pension_id, trigger_kind, trigger_value, params)
    values (c.id, base, 'dc_small_pot', ann, pot.id, 'age', 62, '{}');
    raise exception 'FAIL: two small pot plans for one pot in one scenario';
  exception when unique_violation then null;
  end;
  begin
    insert into public.scenario_events (case_id, scenario_id, event_type, person_id, dc_pension_id, params) values (c.id, early.id, 'dc_small_pot', ann, pot.id, '{}');
    raise exception 'FAIL: small pot plan with no age';
  exception when check_violation then null;
  end;
  -- another scenario can have its own
  insert into public.scenario_events (case_id, scenario_id, event_type, person_id, dc_pension_id, trigger_kind, trigger_value, params)
  values (c.id, early.id, 'dc_small_pot', ann, pot.id, 'age', 58, '{}');

  -- duplicate_scenario copies it
  copy := public.duplicate_scenario(early.id, 'Copy');
  select count(*) into n from public.scenario_events where scenario_id = copy.id and event_type = 'dc_small_pot' and dc_pension_id = pot.id and trigger_value = 58;
  if n <> 1 then raise exception 'FAIL: duplicate_scenario didn''t copy the small pot plan'; end if;

  -- small pots taken before: 0 to 3, default 0
  insert into public.case_person_profiles (case_id, client_id, person_id) values (c.id, c.client_id, ann) returning * into p;
  if p.small_pots_taken <> 0 then raise exception 'FAIL: small_pots_taken default'; end if;
  begin
    update public.case_person_profiles set small_pots_taken = 4 where id = p.id;
    raise exception 'FAIL: four small pots';
  exception when check_violation then null;
  end;
  update public.case_person_profiles set small_pots_taken = 2 where id = p.id;

  -- clone_case copies the count and the plans
  c2 := public.clone_case(c.id, 'Model 2027', '2027-12-01', 2027::smallint);
  if (select small_pots_taken from public.case_person_profiles where case_id = c2.id and person_id = ann) <> 2 then
    raise exception 'FAIL: clone_case didn''t copy small_pots_taken';
  end if;
  select count(*) into n from public.scenario_events where case_id = c2.id and event_type = 'dc_small_pot';
  if n <> 3 then raise exception 'FAIL: clone_case copied % small pot plans, not 3', n; end if;
end;
$$;

reset role;
select 'small_pots tests: ALL PASSED' as result;

rollback;
