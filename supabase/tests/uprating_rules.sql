-- FAT-145: uprating rules in assumption_overrides. DEV only: pnpm db:test
-- One transaction, rolled back at the end. Failed assertions raise and abort.

begin;

insert into auth.users (id, email, aud, role)
values ('00000000-0000-4000-a000-0000000000b7', 'rules-test-a@example.invalid', 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000b7","role":"authenticated"}', true);
insert into public.clients (id, name) values ('80000000-0000-4000-a000-000000000001', 'Rules household');

-- "from-to=rule:value" for one level and key, rules only, in year order
create function pg_temp.rules(p_scope text, p_case uuid, p_scen uuid, p_key text) returns text language sql as $$
  select coalesce(string_agg(coalesce(from_tax_year::text, '-') || '-' || coalesce(to_tax_year::text, '-') || '=' || uprate_by || ':' || (value::float8)::text,
           ' ' order by coalesce(from_tax_year, 2000)), '')
  from public.assumption_overrides
  where scope = p_scope and case_id is not distinct from p_case and scenario_id is not distinct from p_scen and key = p_key and uprate_by is not null;
$$;
create function pg_temp.vals(p_scope text, p_case uuid, p_scen uuid, p_key text) returns text language sql as $$
  select coalesce(string_agg(coalesce(from_tax_year::text, '-') || '-' || coalesce(to_tax_year::text, '-') || '=' || (value::float8)::text,
           ' ' order by coalesce(from_tax_year, 2000)), '')
  from public.assumption_overrides
  where scope = p_scope and case_id is not distinct from p_case and scenario_id is not distinct from p_scen and key = p_key and uprate_by is null;
$$;
create function pg_temp.expect(actual text, expected text, what text) returns void language plpgsql as $$
begin
  if actual is distinct from expected then raise exception 'FAIL: %: got "%", expected "%"', what, actual, expected; end if;
end;
$$;

do $$
declare
  c    public.cases;
  c2   public.cases;
  s    public.scenarios;
  dup  public.scenarios;
  k    constant text := 'isa.annualLimit';
begin
  c := public.create_case('80000000-0000-4000-a000-000000000001', 'Model 2026', '2026-12-01', 2026::smallint);
  select * into s from public.scenarios where case_id = c.id and is_base;

  -- constraints
  begin
    insert into public.assumption_overrides (scope, case_id, key, value, uprate_by) values ('case', c.id, k, 0, 'gdp');
    raise exception 'FAIL: unknown method';
  exception when check_violation then null;
  end;
  begin
    insert into public.assumption_overrides (scope, case_id, key, value, uprate_by) values ('case', c.id, k, 0.03, 'cpi');
    raise exception 'FAIL: a non-fixed rule with a rate';
  exception when check_violation then null;
  end;
  begin
    perform public.set_assumption_override('case', c.id, null, k, 2028::smallint, null, 0, null, null);
    perform public.clear_assumption_override('case', c.id, null, k, null, null, false);
    perform public._paint_assumption_override('case', c.id, null, k, 2028::smallint, null, true, true, 0, null, null);
    raise exception 'FAIL: a rule without a method';
  exception when check_violation then null;
  end;

  -- a value and a rule can share years; two rules can't
  perform public.set_assumption_override('case', c.id, null, k, 2028::smallint, 2028::smallint, 25000, null, null);
  perform public.set_assumption_override('case', c.id, null, k, 2028::smallint, null, 0, null, 'cpi');
  perform pg_temp.expect(pg_temp.vals('case', c.id, null, k), '2028-2028=25000', 'value kept');
  perform pg_temp.expect(pg_temp.rules('case', c.id, null, k), '2028--=cpi:0', 'rule set');
  begin
    insert into public.assumption_overrides (scope, case_id, key, from_tax_year, value, uprate_by) values ('case', c.id, k, 2030, 0, 'rpi');
    raise exception 'FAIL: overlapping rules';
  exception when exclusion_violation then null;
  end;

  -- painting a rule splits rules only, and joins equal neighbours
  perform public.set_assumption_override('case', c.id, null, k, 2030::smallint, 2031::smallint, 0.03, null, 'fixed');
  perform pg_temp.expect(pg_temp.rules('case', c.id, null, k), '2028-2029=cpi:0 2030-2031=fixed:0.03 2032--=cpi:0', 'split rules');
  perform pg_temp.expect(pg_temp.vals('case', c.id, null, k), '2028-2028=25000', 'values untouched by rule paint');
  perform public.set_assumption_override('case', c.id, null, k, 2030::smallint, 2031::smallint, 0, null, 'cpi');
  perform pg_temp.expect(pg_temp.rules('case', c.id, null, k), '2028--=cpi:0', 'joined rules');
  -- same rate but a different method stays apart
  perform public.set_assumption_override('case', c.id, null, k, 2030::smallint, null, 0, null, 'rpi');
  perform pg_temp.expect(pg_temp.rules('case', c.id, null, k), '2028-2029=cpi:0 2030--=rpi:0', 'method differs');

  -- clearing values leaves rules, and the other way round
  perform public.clear_assumption_override('case', c.id, null, k, null, null, false);
  perform pg_temp.expect(pg_temp.vals('case', c.id, null, k), '', 'values cleared');
  perform pg_temp.expect(pg_temp.rules('case', c.id, null, k), '2028-2029=cpi:0 2030--=rpi:0', 'rules survive clearing values');
  perform public.set_assumption_override('case', c.id, null, k, 2028::smallint, 2028::smallint, 25000, null, null);
  perform public.clear_assumption_override('case', c.id, null, k, 2029::smallint, null, true);
  perform pg_temp.expect(pg_temp.rules('case', c.id, null, k), '2028-2028=cpi:0', 'rules cleared from 2029');
  perform pg_temp.expect(pg_temp.vals('case', c.id, null, k), '2028-2028=25000', 'values survive clearing rules');

  -- a scenario rule, then duplicate and clone copy rules
  perform public.set_assumption_override('scenario', c.id, s.id, k, 2027::smallint, null, 0.02, 'Two per cent', 'fixed');
  dup := public.duplicate_scenario(s.id, 'Base (copy)');
  perform pg_temp.expect(pg_temp.rules('scenario', c.id, dup.id, k), '2027--=fixed:0.02', 'duplicate copies rules');
  c2 := public.clone_case(c.id, 'Model 2027', '2027-11-15', 2027::smallint);
  perform pg_temp.expect(pg_temp.rules('case', c2.id, null, k), '2028-2028=cpi:0', 'clone copies case rules');
  perform pg_temp.expect(pg_temp.vals('case', c2.id, null, k), '2028-2028=25000', 'clone copies case values');
  if (select count(*) from public.assumption_overrides o join public.scenarios x on x.id = o.scenario_id
      where o.case_id = c2.id and o.uprate_by = 'fixed' and o.note = 'Two per cent') <> 2 then
    raise exception 'FAIL: clone did not copy both scenarios'' rules';
  end if;
end;
$$;

reset role;
set local role anon;
do $$
begin
  perform public.clear_assumption_override('global', null, null, 'isa.annualLimit', null, null, true);
  raise exception 'FAIL: anon can call clear_assumption_override';
exception when insufficient_privilege then null;
end;
$$;

reset role;
select 'uprating rules tests: ALL PASSED' as result;

rollback;
