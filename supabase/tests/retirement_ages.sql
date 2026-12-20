-- FAT-199: retirement age per person, per scenario, and incomes that end at retirement. Saved, checked, copied by
-- duplicate_scenario and clone_case, and private to their owner.
-- Run against DEV only: pnpm db:test. One transaction, rolled back at the end. Failed assertions raise and abort.

begin;

insert into auth.users (id, email, aud, role)
values ('00000000-0000-4000-a000-0000000001e1', 'retire-test-a@example.invalid', 'authenticated', 'authenticated'),
       ('00000000-0000-4000-a000-0000000001e2', 'retire-test-b@example.invalid', 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000001e1","role":"authenticated"}', true);

insert into public.clients (id, name) values ('92000000-0000-4000-a000-0000000001e1', 'Household one');
insert into public.people (id, client_id, first_name, is_client, date_of_birth, sex) values
  ('93000000-0000-4000-a000-0000000001e1', '92000000-0000-4000-a000-0000000001e1', 'Ann', true, '1981-03-14', 'female');

do $$
declare
  c      public.cases;
  c2     public.cases;
  base   uuid;
  s1     public.scenarios;
  s2     public.scenarios;
  ann    constant uuid := '93000000-0000-4000-a000-0000000001e1';
  job    public.incomes;
  inc    jsonb;
begin
  c := public.create_case('92000000-0000-4000-a000-0000000001e1', 'Model 2026', '2026-12-01', 2026::smallint);
  select id into base from public.scenarios where case_id = c.id and is_base;

  -- Base: 60; a scenario: 58
  perform public.set_retirement_age(base, ann, 60::smallint);
  s1 := public.duplicate_scenario(base, 'Retire at 58');
  if (select retirement_age from public.scenario_retirement_ages where scenario_id = s1.id and person_id = ann) is distinct from 60::smallint then
    raise exception 'FAIL: a duplicated scenario didn''t copy the retirement age';
  end if;
  perform public.set_retirement_age(s1.id, ann, 58::smallint);
  if (select retirement_age from public.scenario_retirement_ages where scenario_id = s1.id and person_id = ann) <> 58
     or (select retirement_age from public.scenario_retirement_ages where scenario_id = base and person_id = ann) <> 60 then
    raise exception 'FAIL: changing a scenario''s age changed another';
  end if;
  begin
    perform public.set_retirement_age(s1.id, ann, 12::smallint);
    raise exception 'FAIL: a retirement age of 12 was saved';
  exception when check_violation then null;
  end;

  -- a scenario made from scratch has none of its own (it uses Base's)
  insert into public.scenarios (case_id, name, is_base) values (c.id, 'From scratch', false) returning * into s2;
  if exists (select 1 from public.scenario_retirement_ages where scenario_id = s2.id) then
    raise exception 'FAIL: a new scenario got its own retirement age';
  end if;
  -- null removes it
  perform public.set_retirement_age(s1.id, ann, 59::smallint);
  perform public.set_retirement_age(s1.id, ann, null);
  if exists (select 1 from public.scenario_retirement_ages where scenario_id = s1.id) then
    raise exception 'FAIL: the age wasn''t removed';
  end if;
  perform public.set_retirement_age(s1.id, ann, 58::smallint);

  -- an income ending at retirement
  inc := jsonb_build_object('case_id', c.id, 'client_id', c.client_id, 'person_id', ann, 'income_type', 'employment', 'amount', 62000,
                            'frequency', 'annual', 'start_tax_year', 2026, 'escalation_type', 'salary', 'end_at_retirement', true);
  job := public.save_income(null, inc, '{"bonus_amount":3000}'::jsonb);
  if not job.end_at_retirement or job.end_tax_year is not null then raise exception 'FAIL: end at retirement not saved'; end if;
  -- saving without it turns it off
  job := public.save_income(job.id, inc - 'end_at_retirement' || '{"end_tax_year":2040}'::jsonb, null);
  if job.end_at_retirement or job.end_tax_year <> 2040 then raise exception 'FAIL: end at retirement not turned off'; end if;
  job := public.save_income(job.id, inc, null);
  -- never with an end year, a one-off or rental
  begin
    perform public.save_income(job.id, inc || '{"end_tax_year":2040}'::jsonb, null);
    raise exception 'FAIL: an end year was saved with end at retirement';
  exception when check_violation then null;
  end;
  begin
    perform public.save_income(null, inc || '{"frequency":"one_off","income_type":"other_taxable","escalation_type":"none"}'::jsonb, null);
    raise exception 'FAIL: a one-off ending at retirement was saved';
  exception when check_violation then null;
  end;

  -- clone_case copies the ages of each scenario, and the income's end
  c2 := public.clone_case(c.id, 'Model 2027', '2027-12-01', 2027::smallint);
  if (select r.retirement_age from public.scenario_retirement_ages r join public.scenarios s on s.id = r.scenario_id
      where s.case_id = c2.id and s.is_base) is distinct from 60::smallint
     or (select r.retirement_age from public.scenario_retirement_ages r join public.scenarios s on s.id = r.scenario_id
      where s.case_id = c2.id and s.name = 'Retire at 58') is distinct from 58::smallint then
    raise exception 'FAIL: clone_case didn''t copy the retirement ages';
  end if;
  if not (select end_at_retirement from public.incomes where case_id = c2.id) then
    raise exception 'FAIL: clone_case didn''t copy end at retirement';
  end if;

  -- deleting the scenario removes its ages
  delete from public.scenarios where id = s1.id;
  if exists (select 1 from public.scenario_retirement_ages where scenario_id = s1.id) then
    raise exception 'FAIL: a deleted scenario''s age was kept';
  end if;
end;
$$;

-- another adviser sees and changes nothing
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000001e2","role":"authenticated"}', true);
do $$
begin
  if exists (select 1 from public.scenario_retirement_ages) then
    raise exception 'FAIL: another adviser can see retirement ages';
  end if;
  begin
    perform public.set_retirement_age((select id from public.scenarios limit 1), '93000000-0000-4000-a000-0000000001e1', 60::smallint);
  exception when no_data_found then null;
  end;
  if exists (select 1 from public.scenario_retirement_ages) then
    raise exception 'FAIL: another adviser set a retirement age';
  end if;
end;
$$;

select 'PASSED: retirement_ages' as result;

rollback;
