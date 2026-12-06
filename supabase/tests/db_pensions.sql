-- FAT-64: db_pensions tests. Run against DEV only: pnpm db:test
-- One transaction, rolled back at the end. Failed assertions raise and abort.

begin;

insert into auth.users (id, email, aud, role)
values ('00000000-0000-4000-a000-0000000000d1', 'db-test-a@example.invalid', 'authenticated', 'authenticated'),
       ('00000000-0000-4000-a000-0000000000d2', 'db-test-b@example.invalid', 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000d1","role":"authenticated"}', true);

insert into public.clients (id, name) values
  ('70000000-0000-4000-a000-000000000001', 'Household one'),
  ('70000000-0000-4000-a000-000000000002', 'Household two');
insert into public.people (id, client_id, first_name, is_client, date_of_birth, sex) values
  ('71000000-0000-4000-a000-000000000001', '70000000-0000-4000-a000-000000000001', 'Ann', true, '1965-04-06', 'female'),
  ('71000000-0000-4000-a000-000000000002', '70000000-0000-4000-a000-000000000002', 'Zed', true, '1960-01-01', 'male');

do $$
declare
  c   public.cases;
  c2  public.cases;
  ann constant uuid := '71000000-0000-4000-a000-000000000001';
  zed constant uuid := '71000000-0000-4000-a000-000000000002';
  d   public.db_pensions;
begin
  c := public.create_case('70000000-0000-4000-a000-000000000001', 'Model 2026', '2026-12-01', 2026::smallint);

  insert into public.db_pensions (case_id, client_id, person_id, scheme_name, annual_pension, pension_as_at, normal_retirement_age,
                                  start_age_years, revaluation_type, revaluation_cap, increase_type, increase_cap,
                                  early_retirement_factor, commutation_factor, tax_free_cash, survivor_rate, cetv, cetv_as_at)
  values (c.id, c.client_id, ann, 'Acme pension scheme', 14000, '2026-11-01', 65, 62, 'cpi', 0.05, 'rpi', 0.05, 0.04, 12, 'maximum', 0.5, 280000, '2026-10-01')
  returning * into d;
  if d.owner_id <> '00000000-0000-4000-a000-0000000000d1' then raise exception 'FAIL: owner_id not defaulted'; end if;

  -- a person can have several schemes
  insert into public.db_pensions (case_id, client_id, person_id, scheme_name, annual_pension, pension_as_at, normal_retirement_age, in_payment)
  values (c.id, c.client_id, ann, 'Old employer', 3000, '2026-11-01', 60, true);

  -- a person from another household can't be attached to this case
  begin
    insert into public.db_pensions (case_id, client_id, person_id, scheme_name, annual_pension, pension_as_at, normal_retirement_age)
    values (c.id, c.client_id, zed, 'X', 1, '2026-11-01', 65);
    raise exception 'FAIL: person from another household';
  exception when foreign_key_violation then null;
  end;

  -- the rules on what can be stored
  begin update public.db_pensions set scheme_name = ' ' where id = d.id; raise exception 'FAIL: blank scheme name';
  exception when check_violation then null; end;
  begin update public.db_pensions set annual_pension = -1 where id = d.id; raise exception 'FAIL: negative pension';
  exception when check_violation then null; end;
  begin update public.db_pensions set normal_retirement_age = 49 where id = d.id; raise exception 'FAIL: normal retirement age 49';
  exception when check_violation then null; end;
  begin update public.db_pensions set start_age_months = 12 where id = d.id; raise exception 'FAIL: 12 months';
  exception when check_violation then null; end;
  begin update public.db_pensions set revaluation_type = 'fixed' where id = d.id; raise exception 'FAIL: fixed revaluation without a rate';
  exception when check_violation then null; end;
  begin update public.db_pensions set revaluation_rate = 0.03 where id = d.id; raise exception 'FAIL: a rate with CPI revaluation';
  exception when check_violation then null; end;
  begin update public.db_pensions set increase_type = 'none' where id = d.id; raise exception 'FAIL: a cap with no increases';
  exception when check_violation then null; end;
  begin update public.db_pensions set commutation_factor = null where id = d.id; raise exception 'FAIL: tax-free cash without a commutation factor';
  exception when check_violation then null; end;
  begin update public.db_pensions set tax_free_cash = 'amount' where id = d.id; raise exception 'FAIL: tax-free cash amount missing';
  exception when check_violation then null; end;
  begin update public.db_pensions set tax_free_cash_amount = 1000 where id = d.id; raise exception 'FAIL: an amount with maximum';
  exception when check_violation then null; end;
  begin update public.db_pensions set in_payment = true where id = d.id; raise exception 'FAIL: in payment with a start age and tax-free cash';
  exception when check_violation then null; end;
  begin update public.db_pensions set cetv_as_at = null where id = d.id; raise exception 'FAIL: CETV without its date';
  exception when check_violation then null; end;
  begin update public.db_pensions set survivor_rate = 1.5 where id = d.id; raise exception 'FAIL: survivor rate over the whole pension';
  exception when check_violation then null; end;
  -- valid changes
  update public.db_pensions set revaluation_type = 'fixed', revaluation_rate = 0.025, revaluation_cap = null where id = d.id;
  update public.db_pensions set tax_free_cash = 'amount', tax_free_cash_amount = 50000 where id = d.id;
  update public.db_pensions set revaluation_type = 'cpi', revaluation_rate = null, revaluation_cap = 0.05, tax_free_cash = 'maximum', tax_free_cash_amount = null where id = d.id;

  -- clone_case copies every scheme, independently
  c2 := public.clone_case(c.id, 'Model 2027', '2027-11-15', 2027::smallint);
  if (select count(*) from public.db_pensions where case_id = c2.id) <> 2 then raise exception 'FAIL: schemes not copied by clone_case'; end if;
  if (select row(annual_pension, pension_as_at, normal_retirement_age, start_age_years, revaluation_type, revaluation_cap, increase_type, increase_cap,
                 early_retirement_factor, commutation_factor, tax_free_cash, survivor_rate, cetv, cetv_as_at, client_id)
      from public.db_pensions where case_id = c2.id and scheme_name = 'Acme pension scheme')
     is distinct from row(14000::numeric(14,2), '2026-11-01'::date, 65::smallint, 62::smallint, 'cpi'::text, 0.05::numeric(7,6), 'rpi'::text, 0.05::numeric(7,6),
                          0.04::numeric(7,6), 12::numeric(6,2), 'maximum'::text, 0.5::numeric(7,6), 280000::numeric(14,2), '2026-10-01'::date, c.client_id) then
    raise exception 'FAIL: scheme not copied correctly';
  end if;
  if not (select in_payment from public.db_pensions where case_id = c2.id and scheme_name = 'Old employer') then raise exception 'FAIL: in payment not copied'; end if;
  update public.db_pensions set annual_pension = 1 where case_id = c2.id;
  if (select annual_pension from public.db_pensions where case_id = c.id and scheme_name = 'Acme pension scheme') <> 14000 then
    raise exception 'FAIL: editing the clone''s scheme changed the original';
  end if;

  -- deleting a case removes its schemes, and only its own
  delete from public.cases where id = c2.id;
  if exists (select 1 from public.db_pensions where case_id = c2.id) then raise exception 'FAIL: schemes left behind'; end if;
  if (select count(*) from public.db_pensions where case_id = c.id) <> 2 then raise exception 'FAIL: the other case''s schemes were deleted'; end if;
end;
$$;

-- User B sees nothing and can't change A's
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000d2","role":"authenticated"}', true);
do $$
begin
  if (select count(*) from public.db_pensions) <> 0 then raise exception 'FAIL: B sees A''s schemes'; end if;
  update public.db_pensions set annual_pension = 1;
  delete from public.db_pensions;
end;
$$;

-- Signed out: no access
reset role;
set local role anon;
do $$
begin
  perform 1 from public.db_pensions;
  raise exception 'FAIL: anon can read db_pensions';
exception when insufficient_privilege then null;
end;
$$;

-- Back as A: B changed nothing
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000d1","role":"authenticated"}', true);
do $$
begin
  if (select count(*) from public.db_pensions where annual_pension in (14000, 3000)) <> 2 then raise exception 'FAIL: B changed or deleted A''s schemes'; end if;
end;
$$;

reset role;
select 'db_pensions tests: ALL PASSED' as result;

rollback;
