-- FAT-86: student loans. Run against DEV only: pnpm db:test
-- One transaction, rolled back at the end. Failed assertions raise and abort.

begin;

insert into auth.users (id, email, aud, role)
values ('00000000-0000-4000-a000-0000000000f3', 'sl-test-a@example.invalid', 'authenticated', 'authenticated'),
       ('00000000-0000-4000-a000-0000000000f4', 'sl-test-b@example.invalid', 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000f3","role":"authenticated"}', true);

insert into public.clients (id, name) values ('98000000-0000-4000-a000-000000000001', 'Household one');
insert into public.people (id, client_id, first_name, is_client, date_of_birth, sex) values
  ('99000000-0000-4000-a000-000000000001', '98000000-0000-4000-a000-000000000001', 'Ann', true, '1990-06-15', 'female'),
  ('99000000-0000-4000-a000-000000000002', '98000000-0000-4000-a000-000000000001', 'Bob', true, '1975-01-01', 'male');

do $$
declare
  c    public.cases;
  c2   public.cases;
  ann  constant uuid := '99000000-0000-4000-a000-000000000001';
  bob  constant uuid := '99000000-0000-4000-a000-000000000002';
  p2   public.student_loans;
  n    int;
begin
  c := public.create_case('98000000-0000-4000-a000-000000000001', 'Model 2026', '2026-12-01', 2026::smallint);

  -- Ann: Plan 2 and a Postgraduate loan; Bob: a Plan 1 loan from before September 2006
  insert into public.student_loans (case_id, client_id, person_id, plan, balance, balance_as_at, first_repayment_tax_year)
  values (c.id, c.client_id, ann, 'plan_2', 45000, '2026-04-05', 2017) returning * into p2;
  if p2.first_loan_before_cutoff then raise exception 'FAIL: cut-off default'; end if;
  insert into public.student_loans (case_id, client_id, person_id, plan, balance, balance_as_at, first_repayment_tax_year)
  values (c.id, c.client_id, ann, 'postgraduate', 12000, '2026-04-05', 2019);
  insert into public.student_loans (case_id, client_id, person_id, plan, balance, balance_as_at, first_repayment_tax_year, first_loan_before_cutoff)
  values (c.id, c.client_id, bob, 'plan_1', 3000, '2026-04-05', 2000, true);

  -- the rules
  begin insert into public.student_loans (case_id, client_id, person_id, plan, balance, balance_as_at, first_repayment_tax_year)
    values (c.id, c.client_id, ann, 'plan_2', 1000, '2026-04-05', 2020); raise exception 'FAIL: two Plan 2 loans for one person';
  exception when unique_violation then null; end;
  begin insert into public.student_loans (case_id, client_id, person_id, plan, balance, balance_as_at, first_repayment_tax_year)
    values (c.id, c.client_id, bob, 'plan_3', 1000, '2026-04-05', 2020); raise exception 'FAIL: an unknown plan';
  exception when check_violation then null; end;
  begin insert into public.student_loans (case_id, client_id, person_id, plan, balance, balance_as_at, first_repayment_tax_year)
    values (c.id, c.client_id, bob, 'plan_4', -1, '2026-04-05', 2020); raise exception 'FAIL: a negative balance';
  exception when check_violation then null; end;
  begin insert into public.student_loans (case_id, client_id, person_id, plan, balance, balance_as_at, first_repayment_tax_year)
    values (c.id, c.client_id, bob, 'plan_2', 1000, '2026-04-05', 2015); raise exception 'FAIL: Plan 2 repayments before 2016/17';
  exception when check_violation then null; end;
  begin insert into public.student_loans (case_id, client_id, person_id, plan, balance, balance_as_at, first_repayment_tax_year)
    values (c.id, c.client_id, bob, 'plan_5', 1000, '2026-04-05', 2025); raise exception 'FAIL: Plan 5 repayments before 2026/27';
  exception when check_violation then null; end;
  begin insert into public.student_loans (case_id, client_id, person_id, plan, balance, balance_as_at, first_repayment_tax_year)
    values (c.id, c.client_id, bob, 'postgraduate', 1000, '2026-04-05', 2018); raise exception 'FAIL: Postgraduate repayments before 2019/20';
  exception when check_violation then null; end;
  begin insert into public.student_loans (case_id, client_id, person_id, plan, balance, balance_as_at, first_repayment_tax_year, first_loan_before_cutoff)
    values (c.id, c.client_id, bob, 'plan_2', 1000, '2026-04-05', 2020, true); raise exception 'FAIL: the cut-off on a Plan 2 loan';
  exception when check_violation then null; end;
  -- Plan 4 can have the cut-off; Plan 5 from 2026/27 is fine
  insert into public.student_loans (case_id, client_id, person_id, plan, balance, balance_as_at, first_repayment_tax_year, first_loan_before_cutoff)
  values (c.id, c.client_id, bob, 'plan_4', 2000, '2026-04-05', 2005, true);
  insert into public.student_loans (case_id, client_id, person_id, plan, balance, balance_as_at, first_repayment_tax_year)
  values (c.id, c.client_id, ann, 'plan_5', 9000, '2026-04-05', 2026);

  -- clone_case copies them
  c2 := public.clone_case(c.id, 'Model 2027', '2027-12-01', 2027::smallint);
  select count(*) into n from public.student_loans where case_id = c2.id;
  if n <> 5 then raise exception 'FAIL: % student loans cloned, not 5', n; end if;
  select count(*) into n from public.student_loans
    where case_id = c2.id and person_id = bob and plan = 'plan_1' and balance = 3000 and first_repayment_tax_year = 2000 and first_loan_before_cutoff;
  if n <> 1 then raise exception 'FAIL: Bob''s Plan 1 loan not cloned as entered'; end if;

  -- deleting the case deletes its loans
  delete from public.cases where id = c2.id;
  if exists (select 1 from public.student_loans where case_id = c2.id) then raise exception 'FAIL: loans outlived their case'; end if;
end;
$$;

-- B sees and changes nothing of A's
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000f4","role":"authenticated"}', true);
do $$
begin
  if (select count(*) from public.student_loans) <> 0 then raise exception 'FAIL: B can see A''s student loans'; end if;
  update public.student_loans set balance = 1;
  delete from public.student_loans;
end;
$$;

reset role;
set local role anon;
do $$
begin
  perform 1 from public.student_loans;
  raise exception 'FAIL: anon can read student loans';
exception when insufficient_privilege then null;
end;
$$;

reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000f3","role":"authenticated"}', true);
do $$
begin
  if (select count(*) from public.student_loans where balance = 1) <> 0 or (select count(*) from public.student_loans) <> 5 then
    raise exception 'FAIL: B changed A''s student loans';
  end if;
end;
$$;

select 'student_loans tests: ALL PASSED' as result;
rollback;
