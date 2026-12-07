-- FAT-69: lump sum allowances on case_person_profiles; FAT-70: the MPAA trigger date. Run against DEV only: pnpm db:test
-- One transaction, rolled back at the end. Failed assertions raise and abort.

begin;

insert into auth.users (id, email, aud, role)
values ('00000000-0000-4000-a000-0000000000d1', 'lsa-test-a@example.invalid', 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000d1","role":"authenticated"}', true);

insert into public.clients (id, name) values ('94000000-0000-4000-a000-000000000001', 'Household one');
insert into public.people (id, client_id, first_name, is_client, date_of_birth, sex) values
  ('95000000-0000-4000-a000-000000000001', '94000000-0000-4000-a000-000000000001', 'Ann', true, '1966-04-06', 'female'),
  ('95000000-0000-4000-a000-000000000002', '94000000-0000-4000-a000-000000000001', 'Bob', true, '1964-01-01', 'male');

do $$
declare
  c    public.cases;
  c2   public.cases;
  ann  constant uuid := '95000000-0000-4000-a000-000000000001';
  bob  constant uuid := '95000000-0000-4000-a000-000000000002';
  p    public.case_person_profiles;
begin
  c := public.create_case('94000000-0000-4000-a000-000000000001', 'Model 2026', '2026-12-01', 2026::smallint);

  -- defaults: nothing used, no protection
  insert into public.case_person_profiles (case_id, client_id, person_id, age_at_death) values (c.id, c.client_id, bob, 90) returning * into p;
  if row(p.lsa_used, p.lsdba_used, p.pension_protection) is distinct from row(0::numeric(14,2), 0::numeric(14,2), 'none'::text) then
    raise exception 'FAIL: defaults';
  end if;

  -- an upsert of the allowances keeps the age at death (as the app does it)
  insert into public.case_person_profiles (case_id, client_id, person_id, lsa_used, lsdba_used, pension_protection, protected_amount)
  values (c.id, c.client_id, bob, 25000, 100000, 'ip2014', 1400000)
  on conflict (case_id, person_id) do update set lsa_used = excluded.lsa_used, lsdba_used = excluded.lsdba_used,
    pension_protection = excluded.pension_protection, protected_amount = excluded.protected_amount
  returning * into p;
  if p.age_at_death <> 90 or p.protected_amount <> 1400000 then raise exception 'FAIL: upsert lost the age or the amount'; end if;

  -- each protection has the figures it needs, and only those
  begin
    insert into public.case_person_profiles (case_id, client_id, person_id, pension_protection) values (c.id, c.client_id, ann, 'ip2016');
    raise exception 'FAIL: IP2016 with no protected amount';
  exception when check_violation then null;
  end;
  begin
    insert into public.case_person_profiles (case_id, client_id, person_id, pension_protection, protected_amount) values (c.id, c.client_id, ann, 'fp2016', 1000000);
    raise exception 'FAIL: FP2016 with a protected amount';
  exception when check_violation then null;
  end;
  begin
    insert into public.case_person_profiles (case_id, client_id, person_id, pension_protection, protected_lsa) values (c.id, c.client_id, ann, 'enhanced', 500000);
    raise exception 'FAIL: enhanced with no LSDBA';
  exception when check_violation then null;
  end;
  begin
    insert into public.case_person_profiles (case_id, client_id, person_id, pension_protection, protected_lsa, protected_lsdba) values (c.id, c.client_id, ann, 'primary', 500000, 400000);
    raise exception 'FAIL: LSDBA below the LSA';
  exception when check_violation then null;
  end;
  begin
    insert into public.case_person_profiles (case_id, client_id, person_id, lsa_used) values (c.id, c.client_id, ann, -1);
    raise exception 'FAIL: negative LSA used';
  exception when check_violation then null;
  end;
  begin
    insert into public.case_person_profiles (case_id, client_id, person_id, pension_protection) values (c.id, c.client_id, ann, 'lta2006');
    raise exception 'FAIL: unknown protection';
  exception when check_violation then null;
  end;
  begin
    insert into public.case_person_profiles (case_id, client_id, person_id, mpaa_triggered_on) values (c.id, c.client_id, ann, '2015-04-05');
    raise exception 'FAIL: MPAA triggered before it existed';
  exception when check_violation then null;
  end;
  insert into public.case_person_profiles (case_id, client_id, person_id, pension_protection, protected_lsa, protected_lsdba, mpaa_triggered_on)
  values (c.id, c.client_id, ann, 'enhanced', 640000, 1600000, '2022-05-01');
  if (select mpaa_triggered_on from public.case_person_profiles where case_id = c.id and person_id = bob) is not null then
    raise exception 'FAIL: MPAA trigger should default to null';
  end if;

  -- clone_case copies them
  c2 := public.clone_case(c.id, 'Model 2027', '2027-12-01', 2027::smallint);
  select * into p from public.case_person_profiles where case_id = c2.id and person_id = bob;
  if row(p.age_at_death, p.lsa_used, p.lsdba_used, p.pension_protection, p.protected_amount)
     is distinct from row(90::smallint, 25000::numeric(14,2), 100000::numeric(14,2), 'ip2014'::text, 1400000::numeric(14,2)) then
    raise exception 'FAIL: clone_case didn''t copy Bob''s allowances';
  end if;
  select * into p from public.case_person_profiles where case_id = c2.id and person_id = ann;
  if row(p.pension_protection, p.protected_lsa, p.protected_lsdba, p.mpaa_triggered_on)
     is distinct from row('enhanced'::text, 640000::numeric(14,2), 1600000::numeric(14,2), '2022-05-01'::date) then
    raise exception 'FAIL: clone_case didn''t copy Ann''s protection';
  end if;
end;
$$;

reset role;
select 'lump_sum_allowances tests: ALL PASSED' as result;

rollback;
