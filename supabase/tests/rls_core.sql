-- FAT-40: RLS isolation test for the core tables.
-- Run against DEV only:  pnpm db:test:rls
-- Everything happens inside one transaction and is rolled back, so it leaves
-- no data behind. Any failed assertion raises an exception and aborts.

begin;

-- Two throwaway users (rolled back at the end)
insert into auth.users (id, email, aud, role)
values ('00000000-0000-4000-a000-00000000000a', 'rls-test-a@example.invalid', 'authenticated', 'authenticated'),
       ('00000000-0000-4000-a000-00000000000b', 'rls-test-b@example.invalid', 'authenticated', 'authenticated');

-- ---------------------------------------------------------------------------
-- Act as user A: create a full household
-- ---------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-00000000000a","role":"authenticated"}', true);

insert into public.clients (id, name) values ('10000000-0000-4000-a000-000000000001', 'Test household A');
insert into public.people (id, client_id, first_name, date_of_birth, sex, is_client) values
  ('20000000-0000-4000-a000-000000000001', '10000000-0000-4000-a000-000000000001', 'Alex', '1965-05-01', 'female', true),
  ('20000000-0000-4000-a000-000000000002', '10000000-0000-4000-a000-000000000001', 'Sam',  '1963-09-12', 'male',   true);
insert into public.relationships (client_id, person_id, related_person_id, relationship_type) values
  ('10000000-0000-4000-a000-000000000001', '20000000-0000-4000-a000-000000000001', '20000000-0000-4000-a000-000000000002', 'spouse');
insert into public.cases (id, client_id, name, valuation_date, start_tax_year) values
  ('30000000-0000-4000-a000-000000000001', '10000000-0000-4000-a000-000000000001', 'Model 2026', '2026-12-01', 2026);
insert into public.scenarios (id, case_id, name, is_base) values
  ('40000000-0000-4000-a000-000000000001', '30000000-0000-4000-a000-000000000001', 'Base', true);

do $$
begin
  -- owner_id defaulted from auth.uid()
  if (select owner_id from public.clients) <> '00000000-0000-4000-a000-00000000000a' then
    raise exception 'FAIL: owner_id did not default to auth.uid()';
  end if;
  if (select count(*) from public.scenarios) <> 1 then
    raise exception 'FAIL: user A cannot see own scenario';
  end if;

  -- data rules
  begin
    insert into public.relationships (client_id, person_id, related_person_id, relationship_type) values
      ('10000000-0000-4000-a000-000000000001', '20000000-0000-4000-a000-000000000002', '20000000-0000-4000-a000-000000000001', 'spouse');
    raise exception 'FAIL: reversed duplicate spouse relationship was accepted';
  exception when unique_violation then null;
  end;
  begin
    insert into public.scenarios (case_id, name, is_base) values ('30000000-0000-4000-a000-000000000001', 'Second base', true);
    raise exception 'FAIL: second base scenario was accepted';
  exception when unique_violation then null;
  end;
  begin
    insert into public.people (client_id, first_name, is_client) values ('10000000-0000-4000-a000-000000000001', 'NoDob', true);
    raise exception 'FAIL: client person without DOB/sex was accepted';
  exception when check_violation then null;
  end;
  begin
    insert into public.clients (name, owner_id) values ('Spoofed', '00000000-0000-4000-a000-00000000000b');
    raise exception 'FAIL: user A could create a row owned by user B';
  exception when insufficient_privilege then null;
  end;
end;
$$;

-- updated_at trigger: refreshed on update (now() is fixed per transaction, so
-- set it back first and check the trigger moves it forward again)
update public.clients set updated_at = '2000-01-01' where id = '10000000-0000-4000-a000-000000000001';
do $$
begin
  if (select updated_at from public.clients) < '2001-01-01' then
    raise exception 'FAIL: updated_at trigger did not fire';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Act as user B: must see and touch nothing of A's
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-00000000000b","role":"authenticated"}', true);

do $$
declare
  n int;
begin
  if (select count(*) from public.clients) <> 0 then raise exception 'FAIL: B sees A''s clients'; end if;
  if (select count(*) from public.people) <> 0 then raise exception 'FAIL: B sees A''s people'; end if;
  if (select count(*) from public.relationships) <> 0 then raise exception 'FAIL: B sees A''s relationships'; end if;
  if (select count(*) from public.cases) <> 0 then raise exception 'FAIL: B sees A''s cases'; end if;
  if (select count(*) from public.scenarios) <> 0 then raise exception 'FAIL: B sees A''s scenarios'; end if;

  update public.clients set name = 'Hacked' where id = '10000000-0000-4000-a000-000000000001';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL: B updated A''s client'; end if;

  delete from public.cases where id = '30000000-0000-4000-a000-000000000001';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL: B deleted A''s case'; end if;

  -- B attaching a case to A's client must fail on the composite FK
  begin
    insert into public.cases (client_id, name, valuation_date, start_tax_year)
    values ('10000000-0000-4000-a000-000000000001', 'Sneaky', '2026-12-01', 2026);
    raise exception 'FAIL: B attached a case to A''s client';
  exception when foreign_key_violation then null;
  end;
end;
$$;

-- ---------------------------------------------------------------------------
-- Signed out (anon): no access at all
-- ---------------------------------------------------------------------------
reset role;
set local role anon;
do $$
begin
  perform 1 from public.clients;
  raise exception 'FAIL: anon can read clients';
exception when insufficient_privilege then null;
end;
$$;

-- Back as A: data untouched by B
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-00000000000a","role":"authenticated"}', true);
do $$
begin
  if (select name from public.clients) <> 'Test household A' then raise exception 'FAIL: A''s client was changed'; end if;
  if (select count(*) from public.cases) <> 1 then raise exception 'FAIL: A''s case was deleted'; end if;
end;
$$;

select 'RLS core tests: ALL PASSED' as result;

rollback;
