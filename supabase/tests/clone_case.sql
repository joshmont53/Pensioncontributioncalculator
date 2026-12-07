-- FAT-46: clone_case() and its guard test. Run against DEV only: pnpm db:test
-- One transaction, rolled back at the end. Failed assertions raise and abort.

begin;

-- ---------------------------------------------------------------------------
-- Guard: every table with a case_id or scenario_id column must be copied by
-- clone_case, and every table with a scenario_id also by duplicate_scenario
-- (FAT-47). Runs as the database owner so the catalogue shows every table.
-- ---------------------------------------------------------------------------
create temporary view clone_guard_missing as
  with scoped as (
    select distinct c.table_name, c.column_name
    from information_schema.columns c
    join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name
    where c.table_schema = 'public'
      and t.table_type = 'BASE TABLE'
      and c.column_name in ('case_id', 'scenario_id')
  ),
  needs as (
    select table_name, 'public.clone_case(uuid,text,date,smallint)' as fn from scoped
    union
    select table_name, 'public.duplicate_scenario(uuid,text)' from scoped where column_name = 'scenario_id'
  )
  select n.table_name, n.fn
  from needs n
  where pg_get_functiondef(n.fn::regprocedure) !~* ('insert\s+into\s+public\.' || n.table_name || '\M');

do $$
declare
  missing text;
begin
  select string_agg(table_name || ' (' || fn || ')', ', ') into missing from clone_guard_missing;
  if missing is not null then
    raise exception 'FAIL: case/scenario-scoped tables not copied: %', missing;
  end if;

  -- the guard notices new tables that the functions ignore (dropped again by the rollback)
  create table public.zz_clone_guard_probe (id uuid primary key, case_id uuid);
  create table public.zz_dup_guard_probe (id uuid primary key, scenario_id uuid);
  if not exists (select 1 from clone_guard_missing where table_name = 'zz_clone_guard_probe') then
    raise exception 'FAIL: guard did not notice a case-scoped table that clone_case ignores';
  end if;
  if (select count(*) from clone_guard_missing where table_name = 'zz_dup_guard_probe') <> 2 then
    raise exception 'FAIL: guard did not notice a scenario-scoped table that clone_case and duplicate_scenario ignore';
  end if;
  drop table public.zz_clone_guard_probe;
  drop table public.zz_dup_guard_probe;
end;
$$;

-- ---------------------------------------------------------------------------
-- Behaviour
-- ---------------------------------------------------------------------------
insert into auth.users (id, email, aud, role)
values ('00000000-0000-4000-a000-0000000000c1', 'clone-test-a@example.invalid', 'authenticated', 'authenticated'),
       ('00000000-0000-4000-a000-0000000000c2', 'clone-test-b@example.invalid', 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000c1","role":"authenticated"}', true);

insert into public.clients (id, name) values ('30000000-0000-4000-a000-000000000001', 'Clone household');
insert into public.cases (id, client_id, name, valuation_date, start_tax_year, status, notes)
values ('31000000-0000-4000-a000-000000000001', '30000000-0000-4000-a000-000000000001', 'Model 2026', '2026-12-01', 2026, 'active', 'Annual review');
insert into public.scenarios (id, case_id, name, is_base, description, sort_order, archived_at) values
  ('32000000-0000-4000-a000-000000000001', '31000000-0000-4000-a000-000000000001', 'Base', true, 'Current plan', 0, null),
  ('32000000-0000-4000-a000-000000000002', '31000000-0000-4000-a000-000000000001', 'Retire at 60', false, 'Early', 1, null),
  ('32000000-0000-4000-a000-000000000003', '31000000-0000-4000-a000-000000000001', 'Old idea', false, null, 2, now());

do $$
declare
  src_id constant uuid := '31000000-0000-4000-a000-000000000001';
  c public.cases;
  n int;
begin
  c := public.clone_case(src_id, 'Model 2027', '2027-11-15', 2027::smallint);

  -- the new case
  if c.id = src_id or c.name <> 'Model 2027' or c.valuation_date <> '2027-11-15' or c.start_tax_year <> 2027 then
    raise exception 'FAIL: new case fields wrong: %', row_to_json(c);
  end if;
  if c.status <> 'draft' then raise exception 'FAIL: clone is not a draft (got %)', c.status; end if;
  if c.cloned_from_case_id <> src_id then raise exception 'FAIL: cloned_from_case_id not set'; end if;
  if c.notes is distinct from 'Annual review' or c.client_id <> '30000000-0000-4000-a000-000000000001' then
    raise exception 'FAIL: notes or client not copied';
  end if;
  if c.owner_id <> '00000000-0000-4000-a000-0000000000c1' then raise exception 'FAIL: clone not owned by the caller'; end if;

  -- scenarios: the two current ones, new ids, same fields, linked to their sources
  select count(*) into n from public.scenarios where case_id = c.id;
  if n <> 2 then raise exception 'FAIL: expected 2 scenarios in the clone, got %', n; end if;
  if exists (select 1 from public.scenarios where case_id = c.id and name = 'Old idea') then
    raise exception 'FAIL: archived scenario was copied';
  end if;
  if not exists (
    select 1 from public.scenarios s join public.scenarios o on o.id = s.cloned_from_scenario_id
    where s.case_id = c.id and s.name = 'Base' and s.is_base and s.description = 'Current plan' and s.sort_order = 0
      and o.id = '32000000-0000-4000-a000-000000000001' and s.id <> o.id and s.archived_at is null
  ) then raise exception 'FAIL: Base scenario not copied correctly'; end if;
  if not exists (
    select 1 from public.scenarios
    where case_id = c.id and name = 'Retire at 60' and not is_base and sort_order = 1
      and cloned_from_scenario_id = '32000000-0000-4000-a000-000000000002'
  ) then raise exception 'FAIL: second scenario not copied correctly'; end if;

  -- independence: change the copy, the original is untouched ...
  update public.cases set name = 'Model 2027 (edited)', notes = 'changed', status = 'active' where id = c.id;
  update public.scenarios set name = 'Renamed', description = 'x' where case_id = c.id and is_base;
  update public.scenarios set archived_at = now() where case_id = c.id and not is_base;
  if (select row(name, notes, status, valuation_date) from public.cases where id = src_id)
     is distinct from row('Model 2026'::text, 'Annual review'::text, 'active'::text, '2026-12-01'::date) then
    raise exception 'FAIL: editing the clone changed the original case';
  end if;
  if (select string_agg(name || ':' || coalesce(description, '') || ':' || (archived_at is null)::text, ',' order by sort_order)
      from public.scenarios where case_id = src_id)
     <> 'Base:Current plan:true,Retire at 60:Early:true,Old idea::false' then
    raise exception 'FAIL: editing the clone''s scenarios changed the original''s';
  end if;
  -- ... and the other way round
  update public.cases set notes = 'original changed' where id = src_id;
  delete from public.scenarios where id = '32000000-0000-4000-a000-000000000002';
  if (select notes from public.cases where id = c.id) <> 'changed'
     or (select count(*) from public.scenarios where case_id = c.id) <> 2 then
    raise exception 'FAIL: changing the original changed the clone';
  end if;

  -- a clone of a clone
  c := public.clone_case(c.id, 'Model 2028', '2028-11-15', 2028::smallint);
  if (select count(*) from public.scenarios where case_id = c.id and is_base) <> 1 then
    raise exception 'FAIL: clone of a clone has no single base';
  end if;

  -- an archived base scenario is still copied, so the clone has a base.
  -- (Since FAT-47 scenarios_one_current_base stops this state being saved; the
  -- rule is deferred here, in a rolled-back test, to check clone_case's own defence.)
  set constraints public.scenarios_one_current_base deferred;
  update public.scenarios set archived_at = now() where case_id = src_id and is_base;
  c := public.clone_case(src_id, 'From archived base', '2027-01-01', 2026::smallint);
  if (select count(*) from public.scenarios where case_id = c.id and is_base and archived_at is null) <> 1 then
    raise exception 'FAIL: clone has no current base when the source base was archived';
  end if;

  -- atomic: an invalid name leaves nothing behind
  select count(*) into n from public.cases;
  begin
    perform public.clone_case(src_id, '  ', '2027-01-01', 2026::smallint);
    raise exception 'FAIL: blank name accepted';
  exception when check_violation then null;
  end;
  if (select count(*) from public.cases) <> n then raise exception 'FAIL: failed clone left a case behind'; end if;

  -- unknown case
  begin
    perform public.clone_case('31000000-0000-4000-a000-0000000000ff', 'Ghost', '2027-01-01', 2026::smallint);
    raise exception 'FAIL: cloned a case that does not exist';
  exception when no_data_found then null;
  end;
end;
$$;

-- User B cannot clone A's case (it is invisible to B)
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000c2","role":"authenticated"}', true);
do $$
begin
  perform public.clone_case('31000000-0000-4000-a000-000000000001', 'Sneaky', '2027-01-01', 2026::smallint);
  raise exception 'FAIL: B cloned A''s case';
exception when no_data_found then null;
end;
$$;

-- Signed out: cannot call it at all
reset role;
set local role anon;
do $$
begin
  perform public.clone_case('31000000-0000-4000-a000-000000000001', 'Anon', '2027-01-01', 2026::smallint);
  raise exception 'FAIL: anon can call clone_case';
exception when insufficient_privilege then null;
end;
$$;

reset role;
select 'clone_case tests: ALL PASSED' as result;

rollback;
