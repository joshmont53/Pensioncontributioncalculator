-- FAT-159: scenario_events tests. Run against DEV only: pnpm db:test
-- One transaction, rolled back at the end. Failed assertions raise and abort.

begin;

insert into auth.users (id, email, aud, role)
values ('00000000-0000-4000-a000-0000000000f1', 'events-test-a@example.invalid', 'authenticated', 'authenticated'),
       ('00000000-0000-4000-a000-0000000000f2', 'events-test-b@example.invalid', 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000f1","role":"authenticated"}', true);

insert into public.clients (id, name) values ('90000000-0000-4000-a000-000000000001', 'Household one');
insert into public.people (id, client_id, first_name, is_client, date_of_birth, sex) values
  ('91000000-0000-4000-a000-000000000001', '90000000-0000-4000-a000-000000000001', 'Ann', true, '1970-06-15', 'female');

do $$
declare
  c      public.cases;
  other  public.cases;
  c2     public.cases;
  ann    constant uuid := '91000000-0000-4000-a000-000000000001';
  base   uuid;
  early  public.scenarios;
  copy   public.scenarios;
  sp     public.state_pensions;
  db     public.db_pensions;
  db2    public.db_pensions;
  ev     public.scenario_events;
begin
  c := public.create_case('90000000-0000-4000-a000-000000000001', 'Model 2026', '2026-12-01', 2026::smallint);
  other := public.create_case('90000000-0000-4000-a000-000000000001', 'Other case', '2026-12-01', 2026::smallint);
  select id into base from public.scenarios where case_id = c.id and is_base;
  insert into public.scenarios (case_id, name, is_base, sort_order) values (c.id, 'Retire early', false, 1) returning * into early;

  insert into public.state_pensions (case_id, client_id, person_id, qualifying_years, qualifying_years_as_at)
  values (c.id, c.client_id, ann, 30, '2026-11-01') returning * into sp;
  insert into public.db_pensions (case_id, client_id, person_id, scheme_name, annual_pension, pension_as_at, normal_retirement_age)
  values (c.id, c.client_id, ann, 'Acme', 14000, '2026-11-01', 65) returning * into db;
  insert into public.db_pensions (case_id, client_id, person_id, scheme_name, annual_pension, pension_as_at, normal_retirement_age)
  values (c.id, c.client_id, ann, 'Old job', 2000, '2026-11-01', 60) returning * into db2;

  insert into public.scenario_events (case_id, scenario_id, event_type, person_id, state_pension_id, params)
  values (c.id, early.id, 'defer_state_pension', ann, sp.id, '{"deferralYears": 2}') returning * into ev;
  if ev.owner_id <> '00000000-0000-4000-a000-0000000000f1' then raise exception 'FAIL: owner_id not defaulted'; end if;
  insert into public.scenario_events (case_id, scenario_id, event_type, person_id, db_pension_id, params)
  values (c.id, early.id, 'take_db_pension', ann, db.id, '{"startAgeYears": 60, "startAgeMonths": 0, "taxFreeCash": "maximum", "taxFreeCashAmount": null}');

  -- one choice per pension per scenario
  begin
    insert into public.scenario_events (case_id, scenario_id, event_type, db_pension_id, params) values (c.id, early.id, 'take_db_pension', db.id, '{}');
    raise exception 'FAIL: two choices for one scheme';
  exception when unique_violation then null;
  end;
  -- the scenario and the pension must be in the event's case
  begin
    insert into public.scenario_events (case_id, scenario_id, event_type, db_pension_id, params) values (other.id, early.id, 'take_db_pension', db2.id, '{}');
    raise exception 'FAIL: scenario from another case';
  exception when foreign_key_violation then null;
  end;
  begin
    insert into public.scenario_events (case_id, scenario_id, event_type, db_pension_id, params)
    select other.id, s.id, 'take_db_pension', db2.id, '{}' from public.scenarios s where s.case_id = other.id;
    raise exception 'FAIL: pension from another case';
  exception when foreign_key_violation then null;
  end;
  -- the rules on what can be stored
  begin insert into public.scenario_events (case_id, scenario_id, event_type, params) values (c.id, early.id, 'retire', '{}');
    raise exception 'FAIL: unknown event type'; exception when check_violation then null; end;
  begin insert into public.scenario_events (case_id, scenario_id, event_type, db_pension_id, params) values (c.id, early.id, 'defer_state_pension', db2.id, '{}');
    raise exception 'FAIL: deferral naming a DB scheme'; exception when check_violation then null; end;
  begin insert into public.scenario_events (case_id, scenario_id, event_type, params) values (c.id, early.id, 'take_db_pension', '{}');
    raise exception 'FAIL: DB choice with no scheme'; exception when check_violation then null; end;
  begin insert into public.scenario_events (case_id, scenario_id, event_type, db_pension_id, params) values (c.id, early.id, 'take_db_pension', db2.id, '[1]');
    raise exception 'FAIL: params not an object'; exception when check_violation then null; end;
  begin insert into public.scenario_events (case_id, scenario_id, event_type, db_pension_id, trigger_kind, trigger_value, params)
    values (c.id, early.id, 'take_db_pension', db2.id, 'age', 60, '{}');
    raise exception 'FAIL: pension choice with a trigger'; exception when check_violation then null; end;
  begin insert into public.scenario_events (case_id, scenario_id, event_type, db_pension_id, trigger_kind, params)
    values (c.id, early.id, 'take_db_pension', db2.id, 'age', '{}');
    raise exception 'FAIL: trigger kind without a value'; exception when check_violation then null; end;

  -- duplicate_scenario copies the choices, for the same pensions
  copy := public.duplicate_scenario(early.id, 'Retire early (copy)');
  if (select count(*) from public.scenario_events where scenario_id = copy.id) <> 2 then raise exception 'FAIL: choices not copied by duplicate_scenario'; end if;
  if (select params from public.scenario_events where scenario_id = copy.id and db_pension_id = db.id) is distinct from
     '{"startAgeYears": 60, "startAgeMonths": 0, "taxFreeCash": "maximum", "taxFreeCashAmount": null}'::jsonb then
    raise exception 'FAIL: params not copied';
  end if;

  -- clone_case copies them, pointing at the copied scenarios and pensions
  c2 := public.clone_case(c.id, 'Model 2027', '2027-11-15', 2027::smallint);
  if (select count(*) from public.scenario_events where case_id = c2.id) <> 4 then raise exception 'FAIL: choices not copied by clone_case'; end if;
  if exists (
    select 1 from public.scenario_events e
    left join public.scenarios s on s.id = e.scenario_id
    left join public.state_pensions p on p.id = e.state_pension_id
    left join public.db_pensions d on d.id = e.db_pension_id
    where e.case_id = c2.id and (s.case_id <> c2.id or coalesce(p.case_id, d.case_id) <> c2.id)
  ) then raise exception 'FAIL: a copied choice points into the old case'; end if;
  if (select d.scheme_name from public.scenario_events e join public.db_pensions d on d.id = e.db_pension_id
      join public.scenarios s on s.id = e.scenario_id where e.case_id = c2.id and s.name = 'Retire early') <> 'Acme' then
    raise exception 'FAIL: the choice went to the wrong scheme';
  end if;
  if (select (params ->> 'deferralYears')::int from public.scenario_events e join public.scenarios s on s.id = e.scenario_id
      where e.case_id = c2.id and s.name = 'Retire early' and e.event_type = 'defer_state_pension') <> 2 then
    raise exception 'FAIL: deferral not copied';
  end if;
  update public.scenario_events set params = '{"deferralYears": 5}' where case_id = c2.id and event_type = 'defer_state_pension';
  if (select (params ->> 'deferralYears')::int from public.scenario_events where scenario_id = early.id and event_type = 'defer_state_pension') <> 2 then
    raise exception 'FAIL: editing the clone''s choice changed the original';
  end if;

  -- deleting a pension or a scenario removes its choices
  delete from public.db_pensions where id = db.id;
  if exists (select 1 from public.scenario_events where db_pension_id = db.id) then raise exception 'FAIL: choice left after its scheme was deleted'; end if;
  delete from public.scenarios where id = copy.id;
  if exists (select 1 from public.scenario_events where scenario_id = copy.id) then raise exception 'FAIL: choices left after their scenario was deleted'; end if;
  if (select count(*) from public.scenario_events where case_id = c.id) <> 1 then raise exception 'FAIL: wrong choices removed'; end if;
end;
$$;

-- User B sees nothing and can't change A's
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000f2","role":"authenticated"}', true);
do $$
begin
  if (select count(*) from public.scenario_events) <> 0 then raise exception 'FAIL: B sees A''s choices'; end if;
  update public.scenario_events set params = '{}';
  delete from public.scenario_events;
end;
$$;

-- Signed out: no access
reset role;
set local role anon;
do $$
begin
  perform 1 from public.scenario_events;
  raise exception 'FAIL: anon can read scenario_events';
exception when insufficient_privilege then null;
end;
$$;

-- Back as A: B changed nothing
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000f1","role":"authenticated"}', true);
do $$
begin
  if (select count(*) from public.scenario_events where params ? 'deferralYears') <> 3 then raise exception 'FAIL: B changed or deleted A''s choices'; end if;
end;
$$;

reset role;
select 'scenario_events tests: ALL PASSED' as result;

rollback;
