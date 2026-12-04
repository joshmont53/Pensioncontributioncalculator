-- FAT-48: case_person_profiles tests. Run against DEV only: pnpm db:test
-- One transaction, rolled back at the end. Failed assertions raise and abort.

begin;

insert into auth.users (id, email, aud, role)
values ('00000000-0000-4000-a000-0000000000e1', 'cpp-test-a@example.invalid', 'authenticated', 'authenticated'),
       ('00000000-0000-4000-a000-0000000000e2', 'cpp-test-b@example.invalid', 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000e1","role":"authenticated"}', true);

insert into public.clients (id, name) values
  ('50000000-0000-4000-a000-000000000001', 'Household one'),
  ('50000000-0000-4000-a000-000000000002', 'Household two');
insert into public.people (id, client_id, first_name, is_client, date_of_birth, sex) values
  ('51000000-0000-4000-a000-000000000001', '50000000-0000-4000-a000-000000000001', 'Ann', true, '1965-04-06', 'female'),
  ('51000000-0000-4000-a000-000000000002', '50000000-0000-4000-a000-000000000002', 'Zed', true, '1960-01-01', 'male');

do $$
declare
  c   public.cases;
  c2  public.cases;
  ann constant uuid := '51000000-0000-4000-a000-000000000001';
  zed constant uuid := '51000000-0000-4000-a000-000000000002';
begin
  c := public.create_case('50000000-0000-4000-a000-000000000001', 'Model 2026', '2026-12-01', 2026::smallint);

  insert into public.case_person_profiles (case_id, client_id, person_id, age_at_death)
  values (c.id, c.client_id, ann, 92);
  if (select owner_id from public.case_person_profiles where case_id = c.id) <> '00000000-0000-4000-a000-0000000000e1' then
    raise exception 'FAIL: owner_id not defaulted';
  end if;

  -- one row per person per case
  begin
    insert into public.case_person_profiles (case_id, client_id, person_id) values (c.id, c.client_id, ann);
    raise exception 'FAIL: second profile for the same person and case';
  exception when unique_violation then null;
  end;

  -- a person from another household can't be attached to this case
  begin
    insert into public.case_person_profiles (case_id, client_id, person_id) values (c.id, '50000000-0000-4000-a000-000000000002', zed);
    raise exception 'FAIL: case from household one with household two';
  exception when foreign_key_violation then null;
  end;
  begin
    insert into public.case_person_profiles (case_id, client_id, person_id) values (c.id, c.client_id, zed);
    raise exception 'FAIL: person from another household';
  exception when foreign_key_violation then null;
  end;

  -- sensible ages only; null means "ONS default"
  begin
    update public.case_person_profiles set age_at_death = 0 where case_id = c.id;
    raise exception 'FAIL: age 0 accepted';
  exception when check_violation then null;
  end;
  begin
    update public.case_person_profiles set age_at_death = 126 where case_id = c.id;
    raise exception 'FAIL: age 126 accepted';
  exception when check_violation then null;
  end;
  update public.case_person_profiles set age_at_death = null where case_id = c.id;
  update public.case_person_profiles set age_at_death = 92 where case_id = c.id;

  -- clone_case copies the profile, independently
  c2 := public.clone_case(c.id, 'Model 2027', '2027-11-15', 2027::smallint);
  if (select age_at_death from public.case_person_profiles where case_id = c2.id and person_id = ann) is distinct from 92::smallint then
    raise exception 'FAIL: profile not copied by clone_case';
  end if;
  update public.case_person_profiles set age_at_death = 95 where case_id = c2.id;
  if (select age_at_death from public.case_person_profiles where case_id = c.id) <> 92 then
    raise exception 'FAIL: editing the clone''s profile changed the original';
  end if;

  -- deleting a case removes its profiles, and only its own
  delete from public.cases where id = c2.id;
  if exists (select 1 from public.case_person_profiles where case_id = c2.id) then
    raise exception 'FAIL: profiles left behind after the case was deleted';
  end if;
  if not exists (select 1 from public.case_person_profiles where case_id = c.id) then
    raise exception 'FAIL: the other case''s profile was deleted';
  end if;
end;
$$;

-- User B sees nothing and can't write into A's case
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000e2","role":"authenticated"}', true);
do $$
begin
  if (select count(*) from public.case_person_profiles) <> 0 then raise exception 'FAIL: B sees A''s profiles'; end if;
  update public.case_person_profiles set age_at_death = 50;
  begin
    insert into public.case_person_profiles (case_id, client_id, person_id)
    select id, client_id, '51000000-0000-4000-a000-000000000001' from public.cases limit 1;
    if found then raise exception 'FAIL: B could insert'; end if;
  exception when foreign_key_violation or insufficient_privilege then null;
  end;
end;
$$;

-- Signed out: no access
reset role;
set local role anon;
do $$
begin
  perform 1 from public.case_person_profiles;
  raise exception 'FAIL: anon can read case_person_profiles';
exception when insufficient_privilege then null;
end;
$$;

-- Back as A: B's update changed nothing
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000e1","role":"authenticated"}', true);
do $$
begin
  if (select age_at_death from public.case_person_profiles) <> 92 then raise exception 'FAIL: B changed A''s profile'; end if;
end;
$$;

reset role;
select 'case_person_profiles tests: ALL PASSED' as result;

rollback;
