-- FAT-152: client_opens tests. Run against DEV only: pnpm db:test
-- One transaction, rolled back at the end. Failed assertions raise and abort.

begin;

insert into auth.users (id, email, aud, role)
values ('00000000-0000-4000-a000-0000000000f1', 'opens-test-a@example.invalid', 'authenticated', 'authenticated'),
       ('00000000-0000-4000-a000-0000000000f2', 'opens-test-b@example.invalid', 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000f1","role":"authenticated"}', true);

insert into public.clients (id, name) values
  ('60000000-0000-4000-a000-000000000001', 'Household one'),
  ('60000000-0000-4000-a000-000000000002', 'Household two');

do $$
declare
  o       public.client_opens;
  version tid;
begin
  o := public.mark_client_opened('60000000-0000-4000-a000-000000000001');
  if o.owner_id <> '00000000-0000-4000-a000-0000000000f1' then raise exception 'FAIL: owner_id not defaulted'; end if;
  if o.last_opened_at <> now() then raise exception 'FAIL: not stamped with the database clock'; end if;

  -- opening again keeps one row per client
  perform public.mark_client_opened('60000000-0000-4000-a000-000000000001');
  if (select count(*) from public.client_opens where client_id = '60000000-0000-4000-a000-000000000001') <> 1 then
    raise exception 'FAIL: more than one row for a client';
  end if;

  -- opening a client doesn't touch the client row (so "Last updated" stays).
  -- now() is fixed within this transaction, so compare the row version (ctid
  -- changes on any update) rather than updated_at.
  select ctid into version from public.clients where id = '60000000-0000-4000-a000-000000000001';
  perform public.mark_client_opened('60000000-0000-4000-a000-000000000001');
  if (select ctid from public.clients where id = '60000000-0000-4000-a000-000000000001') <> version then
    raise exception 'FAIL: opening updated the client row';
  end if;

  -- a client that doesn't exist is refused
  begin
    perform public.mark_client_opened('60000000-0000-4000-a000-0000000000ff');
    raise exception 'FAIL: opened a client that doesn''t exist';
  exception when foreign_key_violation then null;
  end;

  -- the row goes when the client does
  perform public.mark_client_opened('60000000-0000-4000-a000-000000000002');
  delete from public.clients where id = '60000000-0000-4000-a000-000000000002';
  if exists (select 1 from public.client_opens where client_id = '60000000-0000-4000-a000-000000000002') then
    raise exception 'FAIL: row left behind after the client was deleted';
  end if;
end;
$$;

-- User B sees nothing and can't mark A's client as opened
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000f2","role":"authenticated"}', true);
do $$
begin
  if (select count(*) from public.client_opens) <> 0 then raise exception 'FAIL: B sees A''s opens'; end if;
  begin
    perform public.mark_client_opened('60000000-0000-4000-a000-000000000001');
    raise exception 'FAIL: B marked A''s client as opened';
  exception when foreign_key_violation or insufficient_privilege then null;
  end;
  begin
    insert into public.client_opens (client_id, owner_id) values ('60000000-0000-4000-a000-000000000001', '00000000-0000-4000-a000-0000000000f1');
    raise exception 'FAIL: B wrote a row as A';
  exception when insufficient_privilege or unique_violation then null;
  end;
end;
$$;

-- Signed out: no access
reset role;
set local role anon;
do $$
begin
  perform 1 from public.client_opens;
  raise exception 'FAIL: anon can read client_opens';
exception when insufficient_privilege then null;
end;
$$;
do $$
begin
  perform public.mark_client_opened('60000000-0000-4000-a000-000000000001');
  raise exception 'FAIL: anon can call mark_client_opened';
exception when insufficient_privilege then null;
end;
$$;

-- Back as A: still exactly A's one row
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000f1","role":"authenticated"}', true);
do $$
begin
  if (select count(*) from public.client_opens) <> 1 then raise exception 'FAIL: A''s opens changed'; end if;
end;
$$;

reset role;
select 'client_opens tests: ALL PASSED' as result;

rollback;
