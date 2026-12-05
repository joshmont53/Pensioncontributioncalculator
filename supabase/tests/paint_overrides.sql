-- FAT-52: set_assumption_override / clear_assumption_override. DEV only: pnpm db:test
-- One transaction, rolled back at the end. Failed assertions raise and abort.

begin;

insert into auth.users (id, email, aud, role)
values ('00000000-0000-4000-a000-0000000000a7', 'paint-test-a@example.invalid', 'authenticated', 'authenticated'),
       ('00000000-0000-4000-a000-0000000000a8', 'paint-test-b@example.invalid', 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000a7","role":"authenticated"}', true);
insert into public.clients (id, name) values ('70000000-0000-4000-a000-000000000001', 'Paint household');

-- "from-to=value|note" for one level and key, in year order (null years shown as -)
create function pg_temp.layout(p_scope text, p_case uuid, p_scen uuid, p_key text) returns text language sql as $$
  select coalesce(string_agg(coalesce(from_tax_year::text, '-') || '-' || coalesce(to_tax_year::text, '-') || '=' || (value::float8)::text
           || coalesce('|' || note, ''), ' ' order by coalesce(from_tax_year, 2000)), '')
  from public.assumption_overrides
  where scope = p_scope and case_id is not distinct from p_case and scenario_id is not distinct from p_scen and key = p_key;
$$;
create function pg_temp.expect(actual text, expected text, what text) returns void language plpgsql as $$
begin
  if actual is distinct from expected then raise exception 'FAIL: %: got "%", expected "%"', what, actual, expected; end if;
end;
$$;

do $$
declare
  c    public.cases;
  s    public.scenarios;
  k    constant text := 'economic.cpi';
begin
  c := public.create_case('70000000-0000-4000-a000-000000000001', 'Model 2026', '2026-12-01', 2026::smallint);
  select * into s from public.scenarios where case_id = c.id and is_base;

  -- paint onto nothing
  perform public.set_assumption_override('case', c.id, null, k, 2028::smallint, null, 0.03, 'Sticky');
  perform pg_temp.expect(pg_temp.layout('case', c.id, null, k), '2028--=0.03|Sticky', 'first paint');

  -- one year inside an open-ended row splits it in three
  perform public.set_assumption_override('case', c.id, null, k, 2030::smallint, 2030::smallint, 0.04, null);
  perform pg_temp.expect(pg_temp.layout('case', c.id, null, k), '2028-2029=0.03|Sticky 2030-2030=0.04 2031--=0.03|Sticky', 'split');

  -- painting the same value back joins the pieces up again
  perform public.set_assumption_override('case', c.id, null, k, 2030::smallint, 2030::smallint, 0.03, 'Sticky');
  perform pg_temp.expect(pg_temp.layout('case', c.id, null, k), '2028--=0.03|Sticky', 'join');

  -- a different note keeps them apart
  perform public.set_assumption_override('case', c.id, null, k, 2030::smallint, 2030::smallint, 0.03, 'Other');
  perform pg_temp.expect(pg_temp.layout('case', c.id, null, k), '2028-2029=0.03|Sticky 2030-2030=0.03|Other 2031--=0.03|Sticky', 'note differs');

  -- fill forward from 2029 replaces everything after
  perform public.set_assumption_override('case', c.id, null, k, 2029::smallint, null, 0.05, null);
  perform pg_temp.expect(pg_temp.layout('case', c.id, null, k), '2028-2028=0.03|Sticky 2029--=0.05', 'fill forward');

  -- painting across a range edge trims both sides
  perform public.set_assumption_override('case', c.id, null, k, 2027::smallint, 2029::smallint, 0.02, null);
  perform pg_temp.expect(pg_temp.layout('case', c.id, null, k), '2027-2029=0.02 2030--=0.05', 'across edges');

  -- all years replaces the lot
  perform public.set_assumption_override('case', c.id, null, k, null, null, 0.025, ' ');
  perform pg_temp.expect(pg_temp.layout('case', c.id, null, k), '---=0.025', 'all years (blank note → null)');

  -- clear one year splits; clear from a year trims; clear all removes
  perform public.clear_assumption_override('case', c.id, null, k, 2030::smallint, 2030::smallint);
  perform pg_temp.expect(pg_temp.layout('case', c.id, null, k), '--2029=0.025 2031--=0.025', 'clear one year');
  perform public.clear_assumption_override('case', c.id, null, k, 2028::smallint, null);
  perform pg_temp.expect(pg_temp.layout('case', c.id, null, k), '--2027=0.025', 'clear from a year');
  perform public.clear_assumption_override('case', c.id, null, k, null, null);
  perform pg_temp.expect(pg_temp.layout('case', c.id, null, k), '', 'clear all');

  -- levels and keys are separate
  perform public.set_assumption_override('global', null, null, k, null, null, 0.022, null);
  perform public.set_assumption_override('scenario', c.id, s.id, k, 2030::smallint, 2030::smallint, 0.06, null);
  perform public.set_assumption_override('case', c.id, null, 'economic.rpi', null, null, 0.031, null);
  perform public.set_assumption_override('case', c.id, null, k, null, null, 0.03, null);
  perform pg_temp.expect(pg_temp.layout('global', null, null, k), '---=0.022', 'global untouched');
  perform pg_temp.expect(pg_temp.layout('scenario', c.id, s.id, k), '2030-2030=0.06', 'scenario untouched');
  perform pg_temp.expect(pg_temp.layout('case', c.id, null, 'economic.rpi'), '---=0.031', 'other key untouched');

  -- years out of order are refused; scope rules still apply
  begin
    perform public.set_assumption_override('case', c.id, null, k, 2031::smallint, 2030::smallint, 0.03, null);
    raise exception 'FAIL: backwards range';
  exception when check_violation then null;
  end;
  begin
    perform public.set_assumption_override('scenario', c.id, null, k, null, null, 0.03, null);
    raise exception 'FAIL: scenario without a scenario';
  exception when check_violation then null;
  end;
end;
$$;

-- User B: can't see or change A's rows through the functions
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000a8","role":"authenticated"}', true);
do $$
begin
  perform public.clear_assumption_override('global', null, null, 'economic.cpi', null, null);
  perform public.set_assumption_override('global', null, null, 'economic.cpi', null, null, 0.09, null); -- B's own
  if (select count(*) from public.assumption_overrides) <> 1 then raise exception 'FAIL: B sees A''s rows'; end if;
end;
$$;

reset role;
set local role anon;
do $$
begin
  perform public.set_assumption_override('global', null, null, 'economic.cpi', null, null, 0.09, null);
  raise exception 'FAIL: anon can call set_assumption_override';
exception when insufficient_privilege then null;
end;
$$;

reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000a7","role":"authenticated"}', true);
do $$
begin
  if (select value from public.assumption_overrides where scope = 'global') <> 0.022 then raise exception 'FAIL: B changed A''s global'; end if;
end;
$$;

reset role;
select 'paint overrides tests: ALL PASSED' as result;

rollback;
