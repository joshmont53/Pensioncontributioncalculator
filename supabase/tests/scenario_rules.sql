-- FAT-47: scenario rules and functions. Run against DEV only: pnpm db:test
-- One transaction, rolled back at the end. Failed assertions raise and abort.
-- cases_one_current_base is checked at commit, and set_base_scenario defers
-- scenarios_one_current_base. This test never commits, so pg_temp.check_now()
-- runs any pending checks at chosen points and restores the normal timing.

begin;

create function pg_temp.check_now() returns void language plpgsql as $$
begin
  set constraints scenarios_one_current_base, cases_one_current_base immediate;
  set constraints cases_one_current_base deferred;
end;
$$;

insert into auth.users (id, email, aud, role)
values ('00000000-0000-4000-a000-0000000000d1', 'scen-test-a@example.invalid', 'authenticated', 'authenticated'),
       ('00000000-0000-4000-a000-0000000000d2', 'scen-test-b@example.invalid', 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000d1","role":"authenticated"}', true);

insert into public.clients (id, name) values ('40000000-0000-4000-a000-000000000001', 'Scenario household');

do $$
declare
  c        public.cases;
  base_id  uuid;
  early    public.scenarios;
  dup      public.scenarios;
  s        public.scenarios;
begin
  -- create_case still works: case and base arrive together
  c := public.create_case('40000000-0000-4000-a000-000000000001', 'Model 2026', '2026-12-01', 2026::smallint);
  select id into base_id from public.scenarios where case_id = c.id and is_base;
  perform pg_temp.check_now(); -- create_case leaves a valid state

  -- a case on its own (no base) is rejected
  begin
    insert into public.cases (client_id, name, valuation_date, start_tax_year)
    values ('40000000-0000-4000-a000-000000000001', 'No base', '2026-12-01', 2026);
    perform pg_temp.check_now();
    raise exception 'FAIL: case without a base scenario accepted';
  exception when check_violation then
    if sqlerrm not like '%constraint "scenarios_one_current_base"%' then raise; end if;
  end;

  insert into public.scenarios (case_id, name, description, sort_order)
  values (c.id, 'Retire at 60', 'Early retirement', 1) returning * into early;

  -- ---- unique names (case-insensitive, trimmed, archived ignored) ----
  begin
    insert into public.scenarios (case_id, name) values (c.id, '  retire AT 60 ');
    raise exception 'FAIL: duplicate scenario name accepted';
  exception when unique_violation then
    if sqlerrm not like '%scenarios_unique_name_per_case%' then raise; end if;
  end;
  begin
    update public.scenarios set name = 'BASE' where id = early.id;
    raise exception 'FAIL: rename to an existing name accepted';
  exception when unique_violation then null;
  end;

  -- ---- the base can't be archived or un-based directly ----
  begin
    update public.scenarios set archived_at = now() where id = base_id;
    perform pg_temp.check_now();
    raise exception 'FAIL: base scenario archived';
  exception when check_violation then
    if sqlerrm not like '%constraint "scenarios_one_current_base"%' then raise; end if;
  end;
  begin
    update public.scenarios set is_base = false where id = base_id;
    perform pg_temp.check_now();
    raise exception 'FAIL: case left without a base';
  exception when check_violation then null;
  end;
  begin
    delete from public.scenarios where id = base_id;
    perform pg_temp.check_now();
    raise exception 'FAIL: base scenario deleted';
  exception when check_violation then null;
  end;
  -- ordinary scenarios can be archived and restored
  update public.scenarios set archived_at = now() where id = early.id;
  update public.scenarios set archived_at = null where id = early.id;
  perform pg_temp.check_now();

  -- ---- set_base_scenario ----
  s := public.set_base_scenario(early.id);
  if not s.is_base or s.id <> early.id then raise exception 'FAIL: set_base_scenario did not return the new base'; end if;
  if (select is_base from public.scenarios where id = base_id) then raise exception 'FAIL: old base still marked as base'; end if;
  if (select count(*) from public.scenarios where case_id = c.id and is_base) <> 1 then raise exception 'FAIL: not exactly one base'; end if;
  perform pg_temp.check_now(); -- set_base_scenario leaves a valid state
  -- the old base can now be archived ...
  update public.scenarios set archived_at = now() where id = base_id;
  perform pg_temp.check_now();
  -- ... but can't become the base again while archived
  begin
    perform public.set_base_scenario(base_id);
    raise exception 'FAIL: archived scenario made the base';
  exception when check_violation then
    if sqlerrm not like '%constraint "scenarios_base_not_archived"%' then raise; end if;
  end;
  update public.scenarios set archived_at = null where id = base_id;
  -- making the current base the base again is harmless
  s := public.set_base_scenario(early.id);
  if not s.is_base then raise exception 'FAIL: set_base_scenario on the base'; end if;

  -- ---- duplicate_scenario ----
  dup := public.duplicate_scenario(early.id, 'Retire at 60 (copy)');
  if dup.id = early.id or dup.case_id <> c.id or dup.is_base or dup.description <> 'Early retirement'
     or dup.cloned_from_scenario_id <> early.id or dup.archived_at is not null then
    raise exception 'FAIL: duplicate wrong: %', row_to_json(dup);
  end if;
  if dup.sort_order <> (select max(sort_order) from public.scenarios where case_id = c.id) or dup.sort_order <= 1 then
    raise exception 'FAIL: duplicate not added at the end (sort_order %)', dup.sort_order;
  end if;
  if dup.owner_id <> '00000000-0000-4000-a000-0000000000d1' then raise exception 'FAIL: duplicate not owned by the caller'; end if;
  -- independent of its source
  update public.scenarios set name = 'Retire at 62', description = 'later' where id = dup.id;
  if (select row(name, description) from public.scenarios where id = early.id) is distinct from row('Retire at 60'::text, 'Early retirement'::text) then
    raise exception 'FAIL: editing the duplicate changed its source';
  end if;
  -- the name must be new
  begin
    perform public.duplicate_scenario(early.id, 'retire at 62');
    raise exception 'FAIL: duplicate with a clashing name accepted';
  exception when unique_violation then null;
  end;
  begin
    perform public.duplicate_scenario(early.id, '  ');
    raise exception 'FAIL: duplicate with a blank name accepted';
  exception when check_violation then null;
  end;
  begin
    perform public.duplicate_scenario('42000000-0000-4000-a000-0000000000ff', 'Ghost');
    raise exception 'FAIL: duplicated a missing scenario';
  exception when no_data_found then null;
  end;

  -- clone_case still produces exactly one base
  c := public.clone_case(c.id, 'Model 2027', '2027-11-15', 2027::smallint);
  if (select count(*) from public.scenarios where case_id = c.id and is_base and archived_at is null) <> 1 then
    raise exception 'FAIL: clone has no single base';
  end if;
  perform pg_temp.check_now(); -- clone_case and duplicate_scenario leave a valid state

  -- deleting a whole case (cascade) is not blocked by the base rule
  delete from public.cases where id = c.id;
  perform pg_temp.check_now();
end;
$$;

-- User B can't see, duplicate or re-base A's scenarios
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000d2","role":"authenticated"}', true);
do $$
declare
  a_scenario uuid;
begin
  reset role;
  select id into a_scenario from public.scenarios
  where owner_id = '00000000-0000-4000-a000-0000000000d1' and name = 'Retire at 60';
  set local role authenticated;
  begin
    perform public.duplicate_scenario(a_scenario, 'Sneaky');
    raise exception 'FAIL: B duplicated A''s scenario';
  exception when no_data_found then null;
  end;
  begin
    perform public.set_base_scenario(a_scenario);
    raise exception 'FAIL: B re-based A''s scenario';
  exception when no_data_found then null;
  end;
end;
$$;

-- Signed out: cannot call the functions
reset role;
set local role anon;
do $$
begin
  perform public.set_base_scenario('42000000-0000-4000-a000-0000000000ff');
  raise exception 'FAIL: anon can call set_base_scenario';
exception when insufficient_privilege then null;
end;
$$;
do $$
begin
  perform public.duplicate_scenario('42000000-0000-4000-a000-0000000000ff', 'x');
  raise exception 'FAIL: anon can call duplicate_scenario';
exception when insufficient_privilege then null;
end;
$$;

reset role;
select 'scenario rules tests: ALL PASSED' as result;

rollback;
