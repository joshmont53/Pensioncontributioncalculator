-- FAT-49: assumption_overrides tests. Run against DEV only: pnpm db:test
-- One transaction, rolled back at the end. Failed assertions raise and abort.

begin;

insert into auth.users (id, email, aud, role)
values ('00000000-0000-4000-a000-0000000000f1', 'ao-test-a@example.invalid', 'authenticated', 'authenticated'),
       ('00000000-0000-4000-a000-0000000000f2', 'ao-test-b@example.invalid', 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000f1","role":"authenticated"}', true);

insert into public.clients (id, name) values ('60000000-0000-4000-a000-000000000001', 'Overrides household');

do $$
declare
  c     public.cases;
  c2    public.cases;
  other public.cases;
  base  public.scenarios;
  alt   public.scenarios;
  dup   public.scenarios;
  n     int;
begin
  c := public.create_case('60000000-0000-4000-a000-000000000001', 'Model 2026', '2026-12-01', 2026::smallint);
  other := public.create_case('60000000-0000-4000-a000-000000000001', 'Other', '2026-12-01', 2026::smallint);
  select * into base from public.scenarios where case_id = c.id and is_base;
  insert into public.scenarios (case_id, name, sort_order) values (c.id, 'High inflation', 1) returning * into alt;

  -- each level
  insert into public.assumption_overrides (scope, key, value) values ('global', 'economic.cpi', 0.025);
  insert into public.assumption_overrides (scope, case_id, key, from_tax_year, to_tax_year, value, note)
    values ('case', c.id, 'economic.cpi', 2027, 2027, 0.04, 'One-off spike');
  insert into public.assumption_overrides (scope, case_id, scenario_id, key, from_tax_year, value)
    values ('scenario', c.id, alt.id, 'incomeTax.personalAllowance', 2031, 13000);
  if (select owner_id from public.assumption_overrides where scope = 'global') <> '00000000-0000-4000-a000-0000000000f1' then
    raise exception 'FAIL: owner_id not defaulted';
  end if;

  -- scope must match the ids given
  begin
    insert into public.assumption_overrides (scope, case_id, key, value) values ('global', c.id, 'economic.cpi', 0.02);
    raise exception 'FAIL: global with a case';
  exception when check_violation then null;
  end;
  begin
    insert into public.assumption_overrides (scope, key, value) values ('case', 'economic.cpi', 0.02);
    raise exception 'FAIL: case scope without a case';
  exception when check_violation then null;
  end;
  begin
    insert into public.assumption_overrides (scope, case_id, key, value) values ('scenario', c.id, 'economic.cpi', 0.02);
    raise exception 'FAIL: scenario scope without a scenario';
  exception when check_violation then null;
  end;
  begin
    insert into public.assumption_overrides (scope, key, value) values ('other', 'economic.cpi', 0.02);
    raise exception 'FAIL: unknown scope';
  exception when check_violation then null;
  end;

  -- a scenario from another case
  begin
    insert into public.assumption_overrides (scope, case_id, scenario_id, key, value) values ('scenario', other.id, alt.id, 'economic.cpi', 0.02);
    raise exception 'FAIL: scenario from another case';
  exception when foreign_key_violation then null;
  end;

  -- key format and years
  begin
    insert into public.assumption_overrides (scope, key, value) values ('global', 'cpi', 0.02);
    raise exception 'FAIL: key without a group';
  exception when check_violation then null;
  end;
  begin
    insert into public.assumption_overrides (scope, key, value) values ('global', 'economic.cpi; drop', 0.02);
    raise exception 'FAIL: bad key';
  exception when check_violation then null;
  end;
  begin
    insert into public.assumption_overrides (scope, key, from_tax_year, to_tax_year, value) values ('global', 'economic.rpi', 2030, 2029, 0.02);
    raise exception 'FAIL: from after to';
  exception when check_violation then null;
  end;
  begin
    insert into public.assumption_overrides (scope, key, from_tax_year, value) values ('global', 'economic.rpi', 1999, 0.02);
    raise exception 'FAIL: year out of range';
  exception when check_violation then null;
  end;

  -- overlapping years for the same key and level are refused...
  begin
    insert into public.assumption_overrides (scope, case_id, key, from_tax_year, value) values ('case', c.id, 'economic.cpi', 2026, 0.03);
    raise exception 'FAIL: overlap (open-ended over a single year)';
  exception when exclusion_violation then null;
  end;
  begin
    insert into public.assumption_overrides (scope, key, from_tax_year, to_tax_year, value) values ('global', 'economic.cpi', 2040, 2041, 0.03);
    raise exception 'FAIL: overlap with an all-years global';
  exception when exclusion_violation then null;
  end;
  -- ...but neighbouring years, other keys, other levels and other cases are fine
  insert into public.assumption_overrides (scope, case_id, key, from_tax_year, to_tax_year, value) values ('case', c.id, 'economic.cpi', 2026, 2026, 0.03);
  insert into public.assumption_overrides (scope, case_id, key, from_tax_year, value) values ('case', c.id, 'economic.cpi', 2028, 0.025);
  insert into public.assumption_overrides (scope, case_id, key, value) values ('case', c.id, 'economic.rpi', 0.035);
  insert into public.assumption_overrides (scope, case_id, scenario_id, key, from_tax_year, to_tax_year, value) values ('scenario', c.id, alt.id, 'economic.cpi', 2027, 2027, 0.06);
  insert into public.assumption_overrides (scope, case_id, key, from_tax_year, to_tax_year, value) values ('case', other.id, 'economic.cpi', 2027, 2027, 0.05);

  -- duplicate_scenario copies the scenario's overrides, independently
  dup := public.duplicate_scenario(alt.id, 'High inflation (copy)');
  select count(*) into n from public.assumption_overrides where scenario_id = dup.id and case_id = c.id;
  if n <> 2 then raise exception 'FAIL: duplicate_scenario copied % overrides, expected 2', n; end if;
  update public.assumption_overrides set value = 0.07 where scenario_id = dup.id and key = 'economic.cpi';
  if (select value from public.assumption_overrides where scenario_id = alt.id and key = 'economic.cpi') <> 0.06 then
    raise exception 'FAIL: editing the duplicate changed the original';
  end if;

  -- clone_case copies case overrides and copied scenarios' overrides; archived scenarios' stay behind
  update public.scenarios set archived_at = now() where id = dup.id;
  c2 := public.clone_case(c.id, 'Model 2027', '2027-11-15', 2027::smallint);
  select count(*) into n from public.assumption_overrides where case_id = c2.id and scope = 'case';
  if n <> 4 then raise exception 'FAIL: clone copied % case overrides, expected 4', n; end if;
  select count(*) into n
  from public.assumption_overrides o join public.scenarios s on s.id = o.scenario_id
  where o.case_id = c2.id and s.case_id = c2.id and s.name = 'High inflation';
  if n <> 2 then raise exception 'FAIL: clone copied % scenario overrides, expected 2', n; end if;
  if exists (select 1 from public.assumption_overrides o join public.scenarios s on s.id = o.scenario_id where o.case_id = c2.id and s.case_id <> c2.id) then
    raise exception 'FAIL: cloned overrides point at the old scenarios';
  end if;
  if (select count(*) from public.assumption_overrides where case_id = c2.id) <> 6 then
    raise exception 'FAIL: archived scenario''s overrides were copied';
  end if;
  if (select note from public.assumption_overrides where case_id = c2.id and key = 'economic.cpi' and from_tax_year = 2027 and scope = 'case') <> 'One-off spike' then
    raise exception 'FAIL: note not copied';
  end if;
  -- global overrides belong to the adviser, not the case
  if (select count(*) from public.assumption_overrides where scope = 'global') <> 1 then raise exception 'FAIL: globals copied'; end if;

  -- a snapshot: changing the original afterwards doesn't touch the clone
  update public.assumption_overrides set value = 0.09 where case_id = c.id and scope = 'case' and key = 'economic.rpi';
  if (select value from public.assumption_overrides where case_id = c2.id and scope = 'case' and key = 'economic.rpi') <> 0.035 then
    raise exception 'FAIL: clone followed the original';
  end if;

  -- deleting a scenario or a case removes its overrides
  delete from public.scenarios where id = dup.id;
  if exists (select 1 from public.assumption_overrides where scenario_id = dup.id) then raise exception 'FAIL: scenario overrides left behind'; end if;
  delete from public.cases where id = c2.id;
  if exists (select 1 from public.assumption_overrides where case_id = c2.id) then raise exception 'FAIL: case overrides left behind'; end if;
  if not exists (select 1 from public.assumption_overrides where case_id = c.id) then raise exception 'FAIL: other case''s overrides deleted'; end if;
end;
$$;

-- User B sees nothing, changes nothing, and can't attach to A's case
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000f2","role":"authenticated"}', true);
do $$
begin
  if (select count(*) from public.assumption_overrides) <> 0 then raise exception 'FAIL: B sees A''s overrides'; end if;
  update public.assumption_overrides set value = 1;
  delete from public.assumption_overrides;
  -- B's own global override with the same key and years is fine (overlap is per adviser)
  insert into public.assumption_overrides (scope, key, value) values ('global', 'economic.cpi', 0.03);
  begin
    insert into public.assumption_overrides (scope, case_id, key, value)
    values ('case', (select id from public.cases limit 1), 'economic.cpi', 0.03);
    raise exception 'FAIL: B could attach to a case it can''t see';
  exception when foreign_key_violation or not_null_violation or check_violation then null;
  end;
  begin
    insert into public.assumption_overrides (owner_id, scope, key, value) values ('00000000-0000-4000-a000-0000000000f1', 'global', 'economic.rpi', 0.03);
    raise exception 'FAIL: B inserted as A';
  exception when insufficient_privilege then null;
  end;
end;
$$;

-- Signed out: no access
reset role;
set local role anon;
do $$
begin
  perform 1 from public.assumption_overrides;
  raise exception 'FAIL: anon can read assumption_overrides';
exception when insufficient_privilege then null;
end;
$$;

-- Back as A: nothing of A's changed
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000f1","role":"authenticated"}', true);
do $$
begin
  if (select value from public.assumption_overrides where scope = 'global') <> 0.025 then raise exception 'FAIL: B changed A''s global'; end if;
  if (select count(*) from public.assumption_overrides) < 7 then raise exception 'FAIL: B deleted A''s overrides'; end if;
end;
$$;

reset role;
select 'assumption_overrides tests: ALL PASSED' as result;

rollback;
