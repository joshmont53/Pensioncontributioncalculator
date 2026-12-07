-- FAT-65: annuities tests. Run against DEV only: pnpm db:test
-- One transaction, rolled back at the end. Failed assertions raise and abort.

begin;

insert into auth.users (id, email, aud, role)
values ('00000000-0000-4000-a000-0000000000e1', 'annuity-test-a@example.invalid', 'authenticated', 'authenticated'),
       ('00000000-0000-4000-a000-0000000000e2', 'annuity-test-b@example.invalid', 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000e1","role":"authenticated"}', true);

insert into public.clients (id, name) values
  ('80000000-0000-4000-a000-000000000001', 'Household one'),
  ('80000000-0000-4000-a000-000000000002', 'Household two');
insert into public.people (id, client_id, first_name, is_client, date_of_birth, sex) values
  ('81000000-0000-4000-a000-000000000001', '80000000-0000-4000-a000-000000000001', 'Ann', true, '1955-04-06', 'female'),
  ('81000000-0000-4000-a000-000000000003', '80000000-0000-4000-a000-000000000001', 'Bob', true, '1953-02-01', 'male'),
  ('81000000-0000-4000-a000-000000000002', '80000000-0000-4000-a000-000000000002', 'Zed', true, '1950-01-01', 'male');

do $$
declare
  c   public.cases;
  c2  public.cases;
  ann constant uuid := '81000000-0000-4000-a000-000000000001';
  bob constant uuid := '81000000-0000-4000-a000-000000000003';
  zed constant uuid := '81000000-0000-4000-a000-000000000002';
  a   public.annuities;
begin
  c := public.create_case('80000000-0000-4000-a000-000000000001', 'Model 2026', '2026-12-01', 2026::smallint);

  insert into public.annuities (case_id, client_id, person_id, provider, annual_amount, amount_as_at, increase_type, increase_cap,
                                guarantee_years, joint_life_person_id, joint_life_rate)
  values (c.id, c.client_id, ann, 'Acme Life', 6000, '2026-11-01', 'rpi', 0.05, 5, bob, 0.5)
  returning * into a;
  if a.owner_id <> '00000000-0000-4000-a000-0000000000e1' then raise exception 'FAIL: owner_id not defaulted'; end if;

  -- a person can have several; a level fixed-term one
  insert into public.annuities (case_id, client_id, person_id, provider, annual_amount, amount_as_at, end_date)
  values (c.id, c.client_id, ann, 'Fixed term', 2400, '2026-11-01', '2031-10-31');

  -- people from another household can't be attached to this case
  begin
    insert into public.annuities (case_id, client_id, person_id, provider, annual_amount, amount_as_at)
    values (c.id, c.client_id, zed, 'X', 1, '2026-11-01');
    raise exception 'FAIL: person from another household';
  exception when foreign_key_violation then null;
  end;
  begin
    update public.annuities set joint_life_person_id = zed where id = a.id;
    raise exception 'FAIL: joint life with someone from another household';
  exception when foreign_key_violation then null;
  end;

  -- the joint-life person can't be deleted from under the annuity
  begin
    delete from public.people where id = bob;
    raise exception 'FAIL: joint-life person deleted';
  exception when foreign_key_violation then null;
  end;

  -- the rules on what can be stored
  begin update public.annuities set provider = ' ' where id = a.id; raise exception 'FAIL: blank provider';
  exception when check_violation then null; end;
  begin update public.annuities set annual_amount = -1 where id = a.id; raise exception 'FAIL: negative amount';
  exception when check_violation then null; end;
  begin update public.annuities set increase_type = 'fixed' where id = a.id; raise exception 'FAIL: fixed without a rate';
  exception when check_violation then null; end;
  begin update public.annuities set increase_rate = 0.03 where id = a.id; raise exception 'FAIL: a rate with RPI';
  exception when check_violation then null; end;
  begin update public.annuities set increase_type = 'none' where id = a.id; raise exception 'FAIL: a cap with no increases';
  exception when check_violation then null; end;
  begin update public.annuities set end_date = '2026-11-01' where id = a.id; raise exception 'FAIL: end date not after the amount''s date';
  exception when check_violation then null; end;
  begin update public.annuities set guarantee_years = 31 where id = a.id; raise exception 'FAIL: 31 guarantee years';
  exception when check_violation then null; end;
  begin update public.annuities set joint_life_rate = null where id = a.id; raise exception 'FAIL: joint life without a rate';
  exception when check_violation then null; end;
  begin update public.annuities set joint_life_rate = 1.5 where id = a.id; raise exception 'FAIL: joint life over 100 percent';
  exception when check_violation then null; end;
  begin update public.annuities set joint_life_person_id = ann where id = a.id; raise exception 'FAIL: joint life with themselves';
  exception when check_violation then null; end;
  -- valid changes
  update public.annuities set increase_type = 'fixed', increase_rate = 0.03, increase_cap = null where id = a.id;
  update public.annuities set increase_type = 'rpi', increase_rate = null, increase_cap = 0.05 where id = a.id;

  -- clone_case copies every annuity, independently
  c2 := public.clone_case(c.id, 'Model 2027', '2027-11-15', 2027::smallint);
  if (select count(*) from public.annuities where case_id = c2.id) <> 2 then raise exception 'FAIL: annuities not copied by clone_case'; end if;
  if (select row(annual_amount, amount_as_at, increase_type, increase_rate, increase_cap, end_date, guarantee_years, joint_life_person_id, joint_life_rate, client_id)
      from public.annuities where case_id = c2.id and provider = 'Acme Life')
     is distinct from row(6000::numeric(14,2), '2026-11-01'::date, 'rpi'::text, null::numeric(7,6), 0.05::numeric(7,6), null::date, 5::smallint,
                          bob, 0.5::numeric(7,6), c.client_id) then
    raise exception 'FAIL: annuity not copied correctly';
  end if;
  if (select end_date from public.annuities where case_id = c2.id and provider = 'Fixed term') <> '2031-10-31' then raise exception 'FAIL: end date not copied'; end if;
  update public.annuities set annual_amount = 1 where case_id = c2.id;
  if (select annual_amount from public.annuities where case_id = c.id and provider = 'Acme Life') <> 6000 then
    raise exception 'FAIL: editing the clone''s annuity changed the original';
  end if;

  -- deleting a case removes its annuities, and only its own
  delete from public.cases where id = c2.id;
  if exists (select 1 from public.annuities where case_id = c2.id) then raise exception 'FAIL: annuities left behind'; end if;
  if (select count(*) from public.annuities where case_id = c.id) <> 2 then raise exception 'FAIL: the other case''s annuities were deleted'; end if;
end;
$$;

-- User B sees nothing and can't change A's
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000e2","role":"authenticated"}', true);
do $$
begin
  if (select count(*) from public.annuities) <> 0 then raise exception 'FAIL: B sees A''s annuities'; end if;
  update public.annuities set annual_amount = 1;
  delete from public.annuities;
end;
$$;

-- Signed out: no access
reset role;
set local role anon;
do $$
begin
  perform 1 from public.annuities;
  raise exception 'FAIL: anon can read annuities';
exception when insufficient_privilege then null;
end;
$$;

-- Back as A: B changed nothing
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000e1","role":"authenticated"}', true);
do $$
begin
  if (select count(*) from public.annuities where annual_amount in (6000, 2400)) <> 2 then raise exception 'FAIL: B changed or deleted A''s annuities'; end if;
end;
$$;

reset role;
select 'annuities tests: ALL PASSED' as result;

rollback;
