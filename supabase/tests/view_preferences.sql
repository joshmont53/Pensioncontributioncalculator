-- FAT-184: view_preferences tests. Run against DEV only: pnpm db:test
-- One transaction, rolled back at the end. Failed assertions raise and abort.

begin;

insert into auth.users (id, email, aud, role)
values ('00000000-0000-4000-a000-0000000000f3', 'views-test-a@example.invalid', 'authenticated', 'authenticated'),
       ('00000000-0000-4000-a000-0000000000f4', 'views-test-b@example.invalid', 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000f3","role":"authenticated"}', true);

do $$
declare
  p public.view_preferences;
begin
  p := public.set_view_preference('facts.income', 'table');
  if p.owner_id <> '00000000-0000-4000-a000-0000000000f3' then raise exception 'FAIL: owner_id not defaulted'; end if;
  if p.view <> 'table' then raise exception 'FAIL: view not saved'; end if;
  if p.updated_at <> now() then raise exception 'FAIL: not stamped with the database clock'; end if;

  -- setting again keeps one row per key and changes the view
  p := public.set_view_preference('facts.income', 'cards');
  if p.view <> 'cards' then raise exception 'FAIL: view not replaced'; end if;
  if (select count(*) from public.view_preferences where view_key = 'facts.income') <> 1 then
    raise exception 'FAIL: more than one row for a key';
  end if;

  -- an unknown view is refused
  begin
    perform public.set_view_preference('facts.income', 'diagram');
    raise exception 'FAIL: saved an unknown view';
  exception when check_violation then null;
  end;

  -- a badly formed key is refused
  begin
    perform public.set_view_preference('Facts Income', 'table');
    raise exception 'FAIL: saved a badly formed key';
  exception when check_violation then null;
  end;
end;
$$;

-- User B sees none of A's rows, and the same key makes B's own row
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000f4","role":"authenticated"}', true);
do $$
declare
  p public.view_preferences;
begin
  if (select count(*) from public.view_preferences) <> 0 then raise exception 'FAIL: B sees A''s views'; end if;
  p := public.set_view_preference('facts.income', 'visual');
  if p.owner_id <> '00000000-0000-4000-a000-0000000000f4' then raise exception 'FAIL: B''s row not B''s'; end if;
  begin
    insert into public.view_preferences (owner_id, view_key, view) values ('00000000-0000-4000-a000-0000000000f3', 'facts.people', 'table');
    raise exception 'FAIL: B wrote a row as A';
  exception when insufficient_privilege then null;
  end;
end;
$$;

-- Signed out: no access
reset role;
set local role anon;
do $$
begin
  perform 1 from public.view_preferences;
  raise exception 'FAIL: anon can read view_preferences';
exception when insufficient_privilege then null;
end;
$$;
do $$
begin
  perform public.set_view_preference('facts.income', 'table');
  raise exception 'FAIL: anon can call set_view_preference';
exception when insufficient_privilege then null;
end;
$$;

-- Back as A: A's one row is unchanged by B
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000f3","role":"authenticated"}', true);
do $$
begin
  if (select count(*) from public.view_preferences) <> 1 then raise exception 'FAIL: A''s views changed'; end if;
  if (select view from public.view_preferences where view_key = 'facts.income') <> 'cards' then raise exception 'FAIL: B changed A''s view'; end if;
end;
$$;

reset role;
select 'view_preferences tests: ALL PASSED' as result;

rollback;
