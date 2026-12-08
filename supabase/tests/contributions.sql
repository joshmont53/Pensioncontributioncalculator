-- FAT-82: pension contributions; FAT-83: Gift Aid donations. Run against DEV only: pnpm db:test
-- One transaction, rolled back at the end. Failed assertions raise and abort.

begin;

insert into auth.users (id, email, aud, role)
values ('00000000-0000-4000-a000-0000000000f1', 'contrib-test-a@example.invalid', 'authenticated', 'authenticated'),
       ('00000000-0000-4000-a000-0000000000f2', 'contrib-test-b@example.invalid', 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000f1","role":"authenticated"}', true);

insert into public.clients (id, name) values ('96000000-0000-4000-a000-000000000001', 'Household one');
insert into public.people (id, client_id, first_name, is_client, date_of_birth, sex) values
  ('97000000-0000-4000-a000-000000000001', '96000000-0000-4000-a000-000000000001', 'Ann', true, '1980-06-15', 'female'),
  ('97000000-0000-4000-a000-000000000002', '96000000-0000-4000-a000-000000000001', 'Bob', true, '1978-01-01', 'male');

do $$
declare
  c      public.cases;
  c2     public.cases;
  ann    constant uuid := '97000000-0000-4000-a000-000000000001';
  bob    constant uuid := '97000000-0000-4000-a000-000000000002';
  pot    public.assets;
  bobpot public.assets;
  job    public.incomes;
  bobjob public.incomes;
  ss     public.contributions;
  ras    public.contributions;
  ga     public.contributions;
  n      int;
begin
  c := public.create_case('96000000-0000-4000-a000-000000000001', 'Model 2026', '2026-12-01', 2026::smallint);
  pot := public.save_dc_pension(null,
    jsonb_build_object('case_id', c.id, 'client_id', c.client_id, 'name', 'Workplace', 'current_value', 50000, 'value_as_at', '2026-11-01'), ann, '{}'::jsonb);
  bobpot := public.save_dc_pension(null,
    jsonb_build_object('case_id', c.id, 'client_id', c.client_id, 'name', 'Bob SIPP', 'current_value', 10000, 'value_as_at', '2026-11-01'), bob, '{}'::jsonb);
  set constraints all immediate;
  set constraints all deferred;
  job := public.save_income(null, jsonb_build_object('case_id', c.id, 'client_id', c.client_id, 'person_id', ann, 'income_type', 'employment',
    'amount', 60000, 'frequency', 'annual', 'escalation_type', 'salary'), jsonb_build_object('bonus_amount', 5000));
  bobjob := public.save_income(null, jsonb_build_object('case_id', c.id, 'client_id', c.client_id, 'person_id', bob, 'income_type', 'employment',
    'amount', 30000, 'frequency', 'annual', 'escalation_type', 'none'), null);

  -- salary sacrifice 5% with a 3% employer contribution, through Ann's job
  insert into public.contributions (case_id, client_id, person_id, asset_id, employment_income_id, method, employee_basis, employee_value, employer_basis, employer_value)
  values (c.id, c.client_id, ann, pot.id, job.id, 'salary_sacrifice', 'percent', 0.05, 'percent', 0.03) returning * into ss;
  if ss.frequency <> 'annual' or ss.escalation_type <> 'none' or ss.employee_amount_is_net then raise exception 'FAIL: defaults'; end if;

  -- a personal relief at source contribution, £200 a month net, no employment
  insert into public.contributions (case_id, client_id, person_id, asset_id, method, employee_basis, employee_value, employee_amount_is_net, frequency, escalation_type, escalation_rate)
  values (c.id, c.client_id, bob, bobpot.id, 'relief_at_source', 'amount', 200, true, 'monthly', 'fixed', 0.02) returning * into ras;

  -- the rules
  begin insert into public.contributions (case_id, client_id, person_id, asset_id, method, employee_basis, employee_value)
    values (c.id, c.client_id, ann, pot.id, 'net_pay', 'amount', 100); raise exception 'FAIL: net pay without an employment';
  exception when check_violation then null; end;
  begin insert into public.contributions (case_id, client_id, person_id, asset_id, method, employee_basis, employee_value)
    values (c.id, c.client_id, bob, bobpot.id, 'relief_at_source', 'percent', 0.05); raise exception 'FAIL: a percent without an employment';
  exception when check_violation then null; end;
  begin insert into public.contributions (case_id, client_id, person_id, asset_id, employment_income_id, method, employee_basis, employee_value)
    values (c.id, c.client_id, ann, pot.id, job.id, 'net_pay', 'percent', 1.5); raise exception 'FAIL: more than 100 percent';
  exception when check_violation then null; end;
  begin insert into public.contributions (case_id, client_id, person_id, asset_id, employment_income_id, method, employer_basis, employer_value, employee_basis, employee_value)
    values (c.id, c.client_id, ann, pot.id, job.id, 'employer_only', 'amount', 1000, 'amount', 1); raise exception 'FAIL: employee part on employer only';
  exception when check_violation then null; end;
  begin insert into public.contributions (case_id, client_id, person_id, asset_id, employment_income_id, method)
    values (c.id, c.client_id, ann, pot.id, job.id, 'employer_only'); raise exception 'FAIL: employer only with no employer part';
  exception when check_violation then null; end;
  begin insert into public.contributions (case_id, client_id, person_id, asset_id, employment_income_id, method, employee_basis, employee_value, employee_amount_is_net)
    values (c.id, c.client_id, ann, pot.id, job.id, 'net_pay', 'amount', 100, true); raise exception 'FAIL: net amount on net pay';
  exception when check_violation then null; end;
  begin insert into public.contributions (case_id, client_id, person_id, asset_id, employment_income_id, method, employee_basis, employee_value, employer_basis)
    values (c.id, c.client_id, ann, pot.id, job.id, 'net_pay', 'amount', 100, 'amount'); raise exception 'FAIL: employer basis without a value';
  exception when check_violation then null; end;
  begin insert into public.contributions (case_id, client_id, person_id, asset_id, method, employee_basis, employee_value, frequency)
    values (c.id, c.client_id, bob, bobpot.id, 'relief_at_source', 'amount', 100, 'one_off'); raise exception 'FAIL: a one-off with no year';
  exception when check_violation then null; end;
  begin insert into public.contributions (case_id, client_id, person_id, asset_id, method, employee_basis, employee_value, escalation_type)
    values (c.id, c.client_id, bob, bobpot.id, 'relief_at_source', 'amount', 100, 'fixed'); raise exception 'FAIL: fixed with no rate';
  exception when check_violation then null; end;
  -- into someone else's pot, or through someone else's job
  begin insert into public.contributions (case_id, client_id, person_id, asset_id, method, employee_basis, employee_value)
    values (c.id, c.client_id, bob, pot.id, 'relief_at_source', 'amount', 100); raise exception 'FAIL: into another person''s pot';
  exception when check_violation then null; end;
  begin insert into public.contributions (case_id, client_id, person_id, asset_id, employment_income_id, method, employee_basis, employee_value)
    values (c.id, c.client_id, ann, pot.id, bobjob.id, 'net_pay', 'percent', 0.05); raise exception 'FAIL: through another person''s job';
  exception when check_violation then null; end;
  -- only into a DC pension: an employment income id isn't a pot
  begin insert into public.contributions (case_id, client_id, person_id, asset_id, method, employee_basis, employee_value)
    values (c.id, c.client_id, ann, job.id, 'relief_at_source', 'amount', 100); raise exception 'FAIL: into something that isn''t a pension';
  exception when check_violation or foreign_key_violation then null; end;

  -- the employment can't be deleted, or turned into another kind of income, while a contribution is linked
  begin delete from public.incomes where id = job.id; raise exception 'FAIL: deleted an employment with contributions';
  exception when foreign_key_violation then null; end;
  begin update public.incomes set income_type = 'other_taxable' where id = job.id; raise exception 'FAIL: changed the type of an employment with contributions';
  exception when check_violation or foreign_key_violation then null; end;

  -- Gift Aid (FAT-83): no pot, a charity, an amount paid net, no employer or employment
  insert into public.contributions (case_id, client_id, person_id, method, charity_name, employee_basis, employee_value, employee_amount_is_net, frequency)
  values (c.id, c.client_id, ann, 'gift_aid', 'Oxfam', 'amount', 20, true, 'monthly') returning * into ga;
  begin insert into public.contributions (case_id, client_id, person_id, asset_id, method, charity_name, employee_basis, employee_value, employee_amount_is_net)
    values (c.id, c.client_id, ann, pot.id, 'gift_aid', 'Oxfam', 'amount', 20, true); raise exception 'FAIL: Gift Aid into a pot';
  exception when check_violation then null; end;
  begin insert into public.contributions (case_id, client_id, person_id, method, employee_basis, employee_value, employee_amount_is_net)
    values (c.id, c.client_id, ann, 'gift_aid', 'amount', 20, true); raise exception 'FAIL: Gift Aid with no charity';
  exception when check_violation then null; end;
  begin insert into public.contributions (case_id, client_id, person_id, method, charity_name, employee_basis, employee_value, employee_amount_is_net)
    values (c.id, c.client_id, ann, 'gift_aid', 'Oxfam', 'amount', 20, false); raise exception 'FAIL: Gift Aid entered gross';
  exception when check_violation then null; end;
  begin insert into public.contributions (case_id, client_id, person_id, employment_income_id, method, charity_name, employee_basis, employee_value, employee_amount_is_net)
    values (c.id, c.client_id, ann, job.id, 'gift_aid', 'Oxfam', 'percent', 0.01, true); raise exception 'FAIL: Gift Aid as a percent of salary';
  exception when check_violation then null; end;
  begin insert into public.contributions (case_id, client_id, person_id, method, charity_name, employee_basis, employee_value, employee_amount_is_net, employer_basis, employer_value)
    values (c.id, c.client_id, ann, 'gift_aid', 'Oxfam', 'amount', 20, true, 'amount', 10); raise exception 'FAIL: Gift Aid with an employer part';
  exception when check_violation then null; end;
  begin insert into public.contributions (case_id, client_id, person_id, method, employee_basis, employee_value, employee_amount_is_net)
    values (c.id, c.client_id, bob, 'relief_at_source', 'amount', 100, true); raise exception 'FAIL: a pension contribution with no pot';
  exception when check_violation then null; end;
  begin insert into public.contributions (case_id, client_id, person_id, asset_id, method, charity_name, employee_basis, employee_value)
    values (c.id, c.client_id, bob, bobpot.id, 'relief_at_source', 'Oxfam', 'amount', 100); raise exception 'FAIL: a charity on a pension contribution';
  exception when check_violation then null; end;

  -- clone_case copies them onto the copied pot and the copied employment
  c2 := public.clone_case(c.id, 'Model 2027', '2027-12-01', 2027::smallint);
  set constraints all immediate;
  set constraints all deferred;
  select count(*) into n from public.contributions x
    join public.assets a on a.id = x.asset_id and a.case_id = c2.id
    join public.incomes i on i.id = x.employment_income_id and i.case_id = c2.id
    where x.case_id = c2.id and x.method = 'salary_sacrifice' and x.employee_value = 0.05 and x.employer_value = 0.03 and a.name = 'Workplace';
  if n <> 1 then raise exception 'FAIL: salary sacrifice not cloned onto the copies'; end if;
  select count(*) into n from public.contributions x join public.assets a on a.id = x.asset_id and a.case_id = c2.id
    where x.case_id = c2.id and x.method = 'relief_at_source' and x.employee_amount_is_net and x.frequency = 'monthly' and x.escalation_rate = 0.02 and x.employment_income_id is null;
  if n <> 1 then raise exception 'FAIL: relief at source not cloned'; end if;
  select count(*) into n from public.contributions x
    where x.case_id = c2.id and x.method = 'gift_aid' and x.charity_name = 'Oxfam' and x.asset_id is null and x.employee_value = 20 and x.frequency = 'monthly';
  if n <> 1 then raise exception 'FAIL: Gift Aid not cloned'; end if;

  -- deleting the pot deletes its contributions; then the employment can go
  delete from public.assets where id = pot.id;
  set constraints all immediate;
  set constraints all deferred;
  if exists (select 1 from public.contributions where id = ss.id) then raise exception 'FAIL: contribution outlived its pot'; end if;
  delete from public.incomes where id = job.id;
end;
$$;

-- B sees and changes nothing of A's
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000f2","role":"authenticated"}', true);
do $$
begin
  if (select count(*) from public.contributions) <> 0 then raise exception 'FAIL: B can see A''s contributions'; end if;
  update public.contributions set employee_value = 1;
  delete from public.contributions;
end;
$$;

reset role;
set local role anon;
do $$
begin
  perform 1 from public.contributions;
  raise exception 'FAIL: anon can read contributions';
exception when insufficient_privilege then null;
end;
$$;

reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000f1","role":"authenticated"}', true);
do $$
begin
  if (select count(*) from public.contributions where employee_value = 1) <> 0 or (select count(*) from public.contributions) <> 5 then
    raise exception 'FAIL: B changed or deleted A''s contributions';
  end if;
end;
$$;

reset role;
select 'contributions tests: ALL PASSED' as result;

rollback;
