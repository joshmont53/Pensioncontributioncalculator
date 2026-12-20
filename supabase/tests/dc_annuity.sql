-- FAT-200: buying an annuity from a DC pension (scenario_events, event_type 'dc_annuity').
-- Run against DEV only: pnpm db:test. One transaction, rolled back at the end. Failed assertions raise and abort.

begin;

insert into auth.users (id, email, aud, role)
values ('00000000-0000-4000-a000-0000000002a1', 'annuity-test-a@example.invalid', 'authenticated', 'authenticated'),
       ('00000000-0000-4000-a000-0000000002a2', 'annuity-test-b@example.invalid', 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000002a1","role":"authenticated"}', true);

insert into public.clients (id, name) values ('92000000-0000-4000-a000-0000000002a1', 'Household one');
insert into public.people (id, client_id, first_name, is_client, date_of_birth, sex) values
  ('93000000-0000-4000-a000-0000000002a1', '92000000-0000-4000-a000-0000000002a1', 'Ann', true, '1966-05-01', 'female'),
  ('93000000-0000-4000-a000-0000000002a3', '92000000-0000-4000-a000-0000000002a1', 'Bob', true, '1964-01-01', 'male');

do $$
declare
  c     public.cases;
  c2    public.cases;
  base  uuid;
  s2    public.scenarios;
  ann   constant uuid := '93000000-0000-4000-a000-0000000002a1';
  pot   public.assets;
  pot2  public.assets;
  asset jsonb;
  params constant jsonb := '{"portion": "all", "portionAmount": null, "portionPercent": null, "taxFreeCash": "max", "taxFreeCashAmount": null, "increase": "rpi", "increaseRate": null, "rate": null, "provider": null, "frequency": "monthly", "timing": "advance", "guaranteeYears": 0, "jointLifePersonId": null, "jointLifeRate": null, "charge": "none", "chargeAmount": null, "chargePercent": null}';
begin
  c := public.create_case('92000000-0000-4000-a000-0000000002a1', 'Model 2026', '2026-12-01', 2026::smallint);
  select id into base from public.scenarios where case_id = c.id and is_base;
  asset := jsonb_build_object('case_id', c.id, 'client_id', c.client_id, 'value_as_at', '2026-11-01');
  pot := public.save_dc_pension(null, asset || jsonb_build_object('name', 'SIPP', 'current_value', 200000), ann, '{}'::jsonb);
  pot2 := public.save_dc_pension(null, asset || jsonb_build_object('name', 'Workplace pension', 'current_value', 50000), ann, '{}'::jsonb);

  -- bought at an age, and on another pot in a tax year
  insert into public.scenario_events (case_id, scenario_id, event_type, person_id, dc_pension_id, trigger_kind, trigger_value, params)
  values (c.id, base, 'dc_annuity', ann, pot.id, 'age', 70, params);
  insert into public.scenario_events (case_id, scenario_id, event_type, person_id, dc_pension_id, trigger_kind, trigger_value, params)
  values (c.id, base, 'dc_annuity', ann, pot2.id, 'tax_year', 2036, params);
  set constraints all immediate;
  set constraints all deferred;

  -- one per pot per scenario
  begin
    insert into public.scenario_events (case_id, scenario_id, event_type, person_id, dc_pension_id, trigger_kind, trigger_value, params)
    values (c.id, base, 'dc_annuity', ann, pot.id, 'age', 75, params);
    raise exception 'FAIL: two annuities from one pot in a scenario';
  exception when unique_violation then
    if sqlerrm not like '%scenario_events_one_annuity%' then raise; end if;
  end;
  -- an age 40 to 100, a tax year 2000 to 2100
  begin
    update public.scenario_events set trigger_value = 30 where dc_pension_id = pot.id and event_type = 'dc_annuity';
    raise exception 'FAIL: an annuity at 30';
  exception when check_violation then
    if sqlerrm not like '%scenario_events_dc_annuity%' then raise; end if;
  end;
  begin
    update public.scenario_events set trigger_value = 2200 where dc_pension_id = pot2.id and event_type = 'dc_annuity';
    raise exception 'FAIL: an annuity in 2200/01';
  exception when check_violation then null;
  end;
  begin
    update public.scenario_events set trigger_kind = null, trigger_value = null where dc_pension_id = pot.id and event_type = 'dc_annuity';
    raise exception 'FAIL: an annuity with no date';
  exception when check_violation then null;
  end;
  -- it needs its pot, and nothing else
  begin
    insert into public.scenario_events (case_id, scenario_id, event_type, person_id, trigger_kind, trigger_value, params)
    values (c.id, base, 'dc_annuity', ann, 'age', 70, params);
    raise exception 'FAIL: an annuity with no pot';
  exception when check_violation then null;
  end;

  -- duplicate_scenario copies them, and a change to the copy leaves the base alone
  s2 := public.duplicate_scenario(base, 'Annuity at 75');
  set constraints all immediate;
  set constraints all deferred;
  if (select count(*) from public.scenario_events where scenario_id = s2.id and event_type = 'dc_annuity') <> 2 then
    raise exception 'FAIL: duplicate_scenario didn''t copy the annuities';
  end if;
  update public.scenario_events set trigger_value = 75 where scenario_id = s2.id and dc_pension_id = pot.id and event_type = 'dc_annuity';
  if (select trigger_value from public.scenario_events where scenario_id = base and dc_pension_id = pot.id and event_type = 'dc_annuity') <> 70 then
    raise exception 'FAIL: changing the copy changed the base';
  end if;

  -- clone_case copies them onto the new case's pots
  c2 := public.clone_case(c.id, 'Model 2027', '2027-11-15', 2027::smallint);
  set constraints all immediate;
  set constraints all deferred;
  if (select count(*) from public.scenario_events e join public.assets a on a.id = e.dc_pension_id
      where e.case_id = c2.id and e.event_type = 'dc_annuity' and a.case_id = c2.id) <> 4 then
    raise exception 'FAIL: clone_case didn''t copy the annuities onto its own pots';
  end if;

  -- deleting the pot deletes its annuities
  delete from public.assets where id = pot2.id;
  if (select count(*) from public.scenario_events where dc_pension_id = pot2.id) <> 0 then
    raise exception 'FAIL: the pot''s annuities outlived it';
  end if;
end;
$$;

-- RLS: another adviser sees none of them
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000002a2","role":"authenticated"}', true);
do $$
begin
  if (select count(*) from public.scenario_events where event_type = 'dc_annuity') <> 0 then
    raise exception 'FAIL: another adviser can see the annuities';
  end if;
end;
$$;

reset role;
select 'dc annuity tests: ALL PASSED' as result;

rollback;
