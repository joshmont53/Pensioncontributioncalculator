-- FAT-20: incomes, employment_details, self_employment_details, save_income
-- and clone_case. Run against DEV only: pnpm db:test
-- One transaction, rolled back at the end. Failed assertions raise and abort.

begin;

insert into auth.users (id, email, aud, role)
values ('00000000-0000-4000-a000-0000000000f1', 'inc-test-a@example.invalid', 'authenticated', 'authenticated'),
       ('00000000-0000-4000-a000-0000000000f2', 'inc-test-b@example.invalid', 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000f1","role":"authenticated"}', true);

insert into public.clients (id, name) values
  ('60000000-0000-4000-a000-000000000001', 'Household one'),
  ('60000000-0000-4000-a000-000000000002', 'Household two');
insert into public.people (id, client_id, first_name, is_client, date_of_birth, sex) values
  ('61000000-0000-4000-a000-000000000001', '60000000-0000-4000-a000-000000000001', 'Ann', true, '1975-04-06', 'female'),
  ('61000000-0000-4000-a000-000000000002', '60000000-0000-4000-a000-000000000002', 'Zed', true, '1970-01-01', 'male');

create temporary table t_ids (k text primary key, v uuid);
grant all on t_ids to authenticated;

do $$
declare
  c    public.cases;
  inc  public.incomes;
  ann  constant uuid := '61000000-0000-4000-a000-000000000001';
  zed  constant uuid := '61000000-0000-4000-a000-000000000002';
  base jsonb;
begin
  c := public.create_case('60000000-0000-4000-a000-000000000001', 'Model 2026', '2026-12-01', 2026::smallint);
  insert into t_ids values ('case', c.id);
  base := jsonb_build_object('case_id', c.id, 'client_id', c.client_id, 'person_id', ann, 'income_type', 'employment',
                             'amount', 60000, 'frequency', 'annual', 'escalation_type', 'salary');

  -- create with details
  inc := public.save_income(null, base || '{"description":"Salary"}', '{"bonus_amount":5000,"is_director":true}');
  insert into t_ids values ('salary', inc.id);
  if inc.owner_id <> '00000000-0000-4000-a000-0000000000f1' then raise exception 'FAIL: owner_id not defaulted'; end if;
  if inc.certainty <> 'confirmed' then raise exception 'FAIL: certainty default'; end if;
  if (select bonus_amount from public.employment_details where income_id = inc.id) <> 5000
     or not (select is_director from public.employment_details where income_id = inc.id) then
    raise exception 'FAIL: employment details not saved';
  end if;

  -- details for a type that has none are refused (and nothing is saved)
  begin
    perform public.save_income(null, base || '{"income_type":"other_taxable","escalation_type":"cpi"}', '{"bonus_amount":1}');
    raise exception 'FAIL: details accepted for other_taxable';
  exception when check_violation then null;
  end;
  if (select count(*) from public.incomes where case_id = c.id) <> 1 then raise exception 'FAIL: refused save left a row'; end if;

  -- a detail row can't belong to an income of another type
  begin
    insert into public.self_employment_details (income_id) values (inc.id);
    raise exception 'FAIL: self-employment details on an employment income';
  exception when foreign_key_violation then null;
  end;

  -- changing the type through save_income removes the old details
  inc := public.save_income(inc.id, base || '{"income_type":"self_employment","escalation_type":"earnings"}', '{"uses_trading_allowance":true}');
  if exists (select 1 from public.employment_details where income_id = inc.id) then raise exception 'FAIL: old employment details kept'; end if;
  if not (select uses_trading_allowance from public.self_employment_details where income_id = inc.id) then raise exception 'FAIL: self-employment details not saved'; end if;
  inc := public.save_income(inc.id, base || '{"description":"Salary"}', '{"bonus_amount":5000,"is_director":true}');
  if exists (select 1 from public.self_employment_details where income_id = inc.id) then raise exception 'FAIL: old self-employment details kept'; end if;

  -- changing the type directly (bypassing save_income) is blocked while details exist
  begin
    update public.incomes set income_type = 'partnership' where id = inc.id;
    raise exception 'FAIL: type changed under its details';
  exception when check_violation then null;
  end;

  -- updating a missing income
  begin
    perform public.save_income('6f000000-0000-4000-a000-000000000000', base, null);
    raise exception 'FAIL: update of a missing income';
  exception when no_data_found then null;
  end;

  -- constraints
  begin
    perform public.save_income(null, base - 'person_id', null);
    raise exception 'FAIL: employment income without a person';
  exception when check_violation then null;
  end;
  perform public.save_income(null, (base - 'person_id') || '{"income_type":"rental","escalation_type":"cpi"}', null); -- rental: ownership split, no person
  begin
    perform public.save_income(null, base || '{"amount":-1}', null);
    raise exception 'FAIL: negative amount';
  exception when check_violation then null;
  end;
  begin
    perform public.save_income(null, base || '{"frequency":"fortnightly"}', null);
    raise exception 'FAIL: unknown frequency';
  exception when check_violation then null;
  end;
  begin
    perform public.save_income(null, base || '{"start_tax_year":2030,"end_tax_year":2029}', null);
    raise exception 'FAIL: end before start';
  exception when check_violation then null;
  end;
  begin
    perform public.save_income(null, base || '{"frequency":"one_off","start_tax_year":2027,"end_tax_year":2028}', null);
    raise exception 'FAIL: one-off over two years';
  exception when check_violation then null;
  end;
  begin
    perform public.save_income(null, base || '{"escalation_type":"fixed"}', null);
    raise exception 'FAIL: fixed escalation without a rate';
  exception when check_violation then null;
  end;
  begin
    perform public.save_income(null, base || '{"escalation_rate":0.03}', null);
    raise exception 'FAIL: rate without fixed escalation';
  exception when check_violation then null;
  end;
  perform public.save_income(null, base || '{"escalation_type":"fixed","escalation_rate":0.03,"certainty":"possible"}', null);
  begin
    perform public.save_income(null, base || '{"certainty":"maybe"}', null);
    raise exception 'FAIL: unknown certainty';
  exception when check_violation then null;
  end;

  -- a person from another household can't receive this case's income
  begin
    perform public.save_income(null, base || jsonb_build_object('person_id', zed), null);
    raise exception 'FAIL: person from another household';
  exception when foreign_key_violation then null;
  end;
end;
$$;

-- clone_case copies incomes and details, independently
do $$
declare
  c   uuid := (select v from t_ids where k = 'case');
  s   uuid := (select v from t_ids where k = 'salary');
  c2  public.cases;
  s2  uuid;
begin
  c2 := public.clone_case(c, 'Model 2027', '2027-11-15', 2027::smallint);
  if (select count(*) from public.incomes where case_id = c2.id) <> (select count(*) from public.incomes where case_id = c) then
    raise exception 'FAIL: not every income copied';
  end if;
  select id into s2 from public.incomes where case_id = c2.id and description = 'Salary';
  if s2 is null or s2 = s then raise exception 'FAIL: salary not copied as a new row'; end if;
  if (select bonus_amount from public.employment_details where income_id = s2) <> 5000 then raise exception 'FAIL: details not copied'; end if;
  if (select count(*) from public.incomes where case_id = c2.id and escalation_type = 'fixed' and escalation_rate = 0.03 and certainty = 'possible') <> 1 then
    raise exception 'FAIL: escalation or certainty not copied';
  end if;

  update public.incomes set amount = 70000 where id = s2;
  update public.employment_details set bonus_amount = 0 where income_id = s2;
  if (select amount from public.incomes where id = s) <> 60000 or (select bonus_amount from public.employment_details where income_id = s) <> 5000 then
    raise exception 'FAIL: editing the clone changed the original';
  end if;

  -- deleting a case removes its incomes and details, and only its own
  delete from public.cases where id = c2.id;
  if exists (select 1 from public.incomes where case_id = c2.id) or exists (select 1 from public.employment_details where income_id = s2) then
    raise exception 'FAIL: incomes left behind after the case was deleted';
  end if;
  if not exists (select 1 from public.employment_details where income_id = s) then raise exception 'FAIL: the other case''s details were deleted'; end if;
end;
$$;

-- User B sees nothing and can't write into A's case
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000f2","role":"authenticated"}', true);
do $$
declare
  c uuid := (select v from t_ids where k = 'case');
begin
  if (select count(*) from public.incomes) <> 0 then raise exception 'FAIL: B sees A''s incomes'; end if;
  if (select count(*) from public.employment_details) <> 0 then raise exception 'FAIL: B sees A''s employment details'; end if;
  update public.incomes set amount = 1;
  update public.employment_details set bonus_amount = 1;
  begin
    perform public.save_income(null, jsonb_build_object('case_id', c, 'client_id', '60000000-0000-4000-a000-000000000001',
      'person_id', '61000000-0000-4000-a000-000000000001', 'income_type', 'other_taxable', 'amount', 1, 'frequency', 'annual', 'escalation_type', 'none'), null);
    raise exception 'FAIL: B could insert into A''s case';
  exception when foreign_key_violation or insufficient_privilege then null;
  end;
  begin
    perform public.save_income((select v from t_ids where k = 'salary'), jsonb_build_object('person_id', '61000000-0000-4000-a000-000000000001',
      'income_type', 'employment', 'amount', 1, 'frequency', 'annual', 'escalation_type', 'none'), null);
    raise exception 'FAIL: B could update A''s income';
  exception when no_data_found then null;
  end;
end;
$$;

-- Signed out: no access
reset role;
set local role anon;
do $$
begin
  perform 1 from public.incomes;
  raise exception 'FAIL: anon can read incomes';
exception when insufficient_privilege then null;
end;
$$;

-- Back as A: B changed nothing
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000f1","role":"authenticated"}', true);
do $$
declare
  s uuid := (select v from t_ids where k = 'salary');
begin
  if (select amount from public.incomes where id = s) <> 60000 then raise exception 'FAIL: B changed A''s income'; end if;
  if (select bonus_amount from public.employment_details where income_id = s) <> 5000 then raise exception 'FAIL: B changed A''s details'; end if;
end;
$$;

reset role;
select 'incomes tests: ALL PASSED' as result;

rollback;
