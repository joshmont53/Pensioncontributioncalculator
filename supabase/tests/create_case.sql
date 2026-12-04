-- FAT-41: create_case() test. Run against DEV only: pnpm db:test
-- One transaction, rolled back at the end. Failed assertions raise and abort.

begin;

insert into auth.users (id, email, aud, role)
values ('00000000-0000-4000-a000-00000000000a', 'cc-test-a@example.invalid', 'authenticated', 'authenticated'),
       ('00000000-0000-4000-a000-00000000000b', 'cc-test-b@example.invalid', 'authenticated', 'authenticated');

-- User A
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-00000000000a","role":"authenticated"}', true);

insert into public.clients (id, name) values ('10000000-0000-4000-a000-000000000001', 'Household A');

do $$
declare
  c public.cases;
  s public.scenarios;
begin
  c := public.create_case('10000000-0000-4000-a000-000000000001', 'Model 2026', '2026-12-01', 2026::smallint);
  if c.id is null or c.name <> 'Model 2026' or c.status <> 'draft' then
    raise exception 'FAIL: create_case did not return the new case';
  end if;
  if c.owner_id <> '00000000-0000-4000-a000-00000000000a' then
    raise exception 'FAIL: case owner is not the caller';
  end if;

  select * into strict s from public.scenarios where case_id = c.id;
  if not s.is_base or s.name <> 'Base' or s.owner_id <> c.owner_id then
    raise exception 'FAIL: Base scenario not created correctly';
  end if;

  -- custom base scenario name
  c := public.create_case('10000000-0000-4000-a000-000000000001', 'Model 2027', '2027-12-01', 2027::smallint, 'notes', 'Current plan');
  if (select name from public.scenarios where case_id = c.id and is_base) <> 'Current plan' then
    raise exception 'FAIL: custom base scenario name ignored';
  end if;

  -- atomic: a bad case leaves no scenario behind (blank name fails the check)
  begin
    perform public.create_case('10000000-0000-4000-a000-000000000001', '   ', '2026-12-01', 2026::smallint);
    raise exception 'FAIL: blank case name accepted';
  exception when check_violation then null;
  end;
  -- and a bad base scenario name rolls back the case
  begin
    perform public.create_case('10000000-0000-4000-a000-000000000001', 'Rollback me', '2026-12-01', 2026::smallint, null, '');
    raise exception 'FAIL: blank base scenario name accepted';
  exception when check_violation then null;
  end;
  if exists (select 1 from public.cases where name = 'Rollback me') then
    raise exception 'FAIL: case kept although its Base scenario failed';
  end if;
  if (select count(*) from public.cases) <> 2 or (select count(*) from public.scenarios) <> 2 then
    raise exception 'FAIL: unexpected rows after failed calls';
  end if;
end;
$$;

-- User B cannot create a case under A's client
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-00000000000b","role":"authenticated"}', true);
do $$
begin
  perform public.create_case('10000000-0000-4000-a000-000000000001', 'Sneaky', '2026-12-01', 2026::smallint);
  raise exception 'FAIL: B created a case under A''s client';
exception when foreign_key_violation then null;
end;
$$;

-- Signed out: cannot call it at all
reset role;
set local role anon;
do $$
begin
  perform public.create_case('10000000-0000-4000-a000-000000000001', 'Anon', '2026-12-01', 2026::smallint);
  raise exception 'FAIL: anon can call create_case';
exception when insufficient_privilege then null;
end;
$$;

reset role;
select 'create_case tests: ALL PASSED' as result;

rollback;
