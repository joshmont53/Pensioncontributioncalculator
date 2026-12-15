-- FAT-113 to FAT-115: shortfall funding. A cash account's Keep at least and end date, and a scenario's plan choices and
-- custom order, saved, copied by duplicate_scenario and clone_case, and private to their owner.
-- Run against DEV only: pnpm db:test. One transaction, rolled back at the end. Failed assertions raise and abort.

begin;

insert into auth.users (id, email, aud, role)
values ('00000000-0000-4000-a000-0000000001f1', 'funding-test-a@example.invalid', 'authenticated', 'authenticated'),
       ('00000000-0000-4000-a000-0000000001f2', 'funding-test-b@example.invalid', 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000001f1","role":"authenticated"}', true);

insert into public.clients (id, name) values ('92000000-0000-4000-a000-0000000001f1', 'Household one');
insert into public.people (id, client_id, first_name, is_client, date_of_birth, sex) values
  ('93000000-0000-4000-a000-0000000001f1', '92000000-0000-4000-a000-0000000001f1', 'Ann', true, '1968-05-01', 'female');

do $$
declare
  c      public.cases;
  c2     public.cases;
  base   uuid;
  s1     public.scenarios;
  s2     public.scenarios;
  ann    constant uuid := '93000000-0000-4000-a000-0000000001f1';
  kept   public.assets;
  fixed  public.assets;
  own    public.assets;
  isa    public.assets;
  asset  jsonb;
  owners jsonb;
begin
  c := public.create_case('92000000-0000-4000-a000-0000000001f1', 'Model 2026', '2026-12-01', 2026::smallint);
  select id into base from public.scenarios where case_id = c.id and is_base;
  s1 := public.duplicate_scenario(base, 'Spend more');
  asset := jsonb_build_object('case_id', c.id, 'client_id', c.client_id, 'value_as_at', '2026-11-01');
  owners := jsonb_build_array(jsonb_build_object('person_id', ann, 'share', 1));

  -- a cash account she keeps £5,000 in, and a fixed term to 1 January 2029
  kept := public.save_cash_account(null, asset || '{"name":"Easy access","current_value":20000}', owners, '{"keep_at_least":5000}'::jsonb);
  fixed := public.save_cash_account(null, asset || '{"name":"Fixed term","current_value":30000}', owners, '{"account_type":"fixed_term","end_date":"2029-01-01"}'::jsonb);
  if (select row(keep_at_least, end_date) from public.cash_details where asset_id = kept.id) is distinct from row(5000::numeric(14,2), null::date)
     or (select row(keep_at_least, end_date) from public.cash_details where asset_id = fixed.id) is distinct from row(null::numeric(14,2), '2029-01-01'::date) then
    raise exception 'FAIL: Keep at least or the end date not saved';
  end if;
  -- saving again keeps them
  kept := public.save_cash_account(kept.id, asset || '{"name":"Easy access","current_value":21000}', owners, '{"keep_at_least":6000}'::jsonb);
  if (select keep_at_least from public.cash_details where asset_id = kept.id) <> 6000 then raise exception 'FAIL: Keep at least not updated'; end if;
  begin
    perform public.save_cash_account(null, asset || '{"name":"Bad","current_value":1}', owners, '{"keep_at_least":-1}'::jsonb);
    raise exception 'FAIL: a negative Keep at least was saved';
  exception when check_violation then null;
  end;

  -- an ISA, and a cash account the "Spend more" scenario created
  isa := public.save_investment(null, asset || '{"name":"ISA","current_value":30000}', owners, '{"wrapper":"isa","base_cost":0}'::jsonb);
  own := public.save_cash_account(null, asset || jsonb_build_object('name', 'New saver', 'current_value', 0, 'scenario_id', s1.id), owners, '{}'::jsonb);

  -- the scenario's choices: the ISA left out, the fixed term put back, the account's floor changed, its own account
  -- kept at £100; a choice that changes nothing isn't kept; and a custom order
  perform public.save_scenario_funding(s1.id,
    jsonb_build_array(
      jsonb_build_object('asset_id', isa.id, 'excluded', true),
      jsonb_build_object('asset_id', fixed.id, 'put_back', true),
      jsonb_build_object('asset_id', kept.id, 'keep_at_least', 0),
      jsonb_build_object('asset_id', own.id, 'keep_at_least', 100),
      jsonb_build_object('asset_id', base, 'excluded', false)
    ),
    jsonb_build_array(
      jsonb_build_object('asset_id', fixed.id),
      jsonb_build_object('asset_id', isa.id, 'draw_limit', 'cgtExempt')
    ));
  if (select count(*) from public.scenario_funding_plans where scenario_id = s1.id) <> 4 then
    raise exception 'FAIL: the plan choices (a no-op one isn''t kept)';
  end if;
  if (select array_agg(row(position, asset_id, draw_limit)::text order by position) from public.scenario_funding_order where scenario_id = s1.id)
     is distinct from array[row(0::smallint, fixed.id, 'all'::text)::text, row(1::smallint, isa.id, 'cgtExempt'::text)::text] then
    raise exception 'FAIL: the custom order';
  end if;
  begin
    perform public.save_scenario_funding(s1.id, '[]'::jsonb, jsonb_build_array(jsonb_build_object('asset_id', isa.id, 'draw_limit', 'most')));
    raise exception 'FAIL: an unknown limit was saved';
  exception when check_violation then null;
  end;

  -- saving again replaces them
  perform public.save_scenario_funding(s1.id, jsonb_build_array(jsonb_build_object('asset_id', isa.id, 'excluded', true), jsonb_build_object('asset_id', own.id, 'keep_at_least', 100)), '[]'::jsonb);
  if (select count(*) from public.scenario_funding_plans where scenario_id = s1.id) <> 2
     or (select count(*) from public.scenario_funding_order where scenario_id = s1.id) <> 0 then
    raise exception 'FAIL: saving again didn''t replace the choices';
  end if;
  perform public.save_scenario_funding(s1.id,
    jsonb_build_array(jsonb_build_object('asset_id', isa.id, 'excluded', true), jsonb_build_object('asset_id', own.id, 'keep_at_least', 100)),
    jsonb_build_array(jsonb_build_object('asset_id', own.id)));

  -- duplicate_scenario copies them, onto its copy of the scenario's own account
  s2 := public.duplicate_scenario(s1.id, 'Spend more 2');
  if (select count(*) from public.scenario_funding_plans where scenario_id = s2.id and asset_id = isa.id and excluded) <> 1 then
    raise exception 'FAIL: duplicate_scenario didn''t copy the choice on a case plan';
  end if;
  if (select count(*) from public.scenario_funding_plans f join public.assets a on a.id = f.asset_id
      where f.scenario_id = s2.id and a.scenario_id = s2.id and f.keep_at_least = 100) <> 1 then
    raise exception 'FAIL: duplicate_scenario didn''t move the choice onto its own copy of the plan';
  end if;
  if (select count(*) from public.scenario_funding_order f join public.assets a on a.id = f.asset_id where f.scenario_id = s2.id and a.scenario_id = s2.id) <> 1 then
    raise exception 'FAIL: duplicate_scenario didn''t copy the custom order';
  end if;

  -- clone_case copies the cash columns and every scenario's choices, onto the copied plans
  c2 := public.clone_case(c.id, 'Model 2027', '2027-11-15', 2027::smallint);
  if (select count(*) from public.cash_details where case_id = c2.id and keep_at_least = 6000) <> 1
     or (select count(*) from public.cash_details where case_id = c2.id and end_date = '2029-01-01') <> 1 then
    raise exception 'FAIL: clone_case didn''t copy Keep at least or the end date';
  end if;
  if (select count(*) from public.scenario_funding_plans where case_id = c2.id) <> 4
     or (select count(*) from public.scenario_funding_order where case_id = c2.id) <> 2 then
    raise exception 'FAIL: clone_case didn''t copy the choices (two scenarios, two each) or the orders';
  end if;
  if exists (select 1 from public.scenario_funding_plans f join public.assets a on a.id = f.asset_id where f.case_id = c2.id and a.case_id <> c2.id) then
    raise exception 'FAIL: clone_case left a choice on the old case''s plan';
  end if;

  -- a new scenario made from scratch starts with Base's choices and order on the case's own plans
  perform public.save_scenario_funding(base,
    jsonb_build_array(jsonb_build_object('asset_id', fixed.id, 'put_back', true)),
    jsonb_build_array(jsonb_build_object('asset_id', kept.id), jsonb_build_object('asset_id', isa.id, 'draw_limit', 'cgtExempt')));
  insert into public.scenarios (case_id, name, is_base, sort_order) values (c.id, 'From scratch', false, 9) returning * into s2;
  if (select count(*) from public.scenario_funding_plans where scenario_id = s2.id and asset_id = fixed.id and put_back) <> 1
     or (select array_agg(asset_id order by position) from public.scenario_funding_order where scenario_id = s2.id) is distinct from array[kept.id, isa.id] then
    raise exception 'FAIL: a new scenario didn''t start with Base''s choices';
  end if;

  -- deleting a plan deletes the choices about it
  delete from public.assets where id = isa.id;
  if exists (select 1 from public.scenario_funding_plans where asset_id = isa.id) then raise exception 'FAIL: a choice outlived its plan'; end if;
end;
$$;

-- what A has, to check B changes none of it
select set_config('test.plans', (select count(*) from public.scenario_funding_plans)::text, true),
       set_config('test.order', (select count(*) from public.scenario_funding_order)::text, true);

-- User B sees nothing and can't change A's
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000001f2","role":"authenticated"}', true);
do $$
declare
  s uuid;
begin
  if (select count(*) from public.scenario_funding_plans) <> 0 or (select count(*) from public.scenario_funding_order) <> 0 then
    raise exception 'FAIL: B sees A''s choices';
  end if;
  update public.scenario_funding_plans set keep_at_least = 1;
  delete from public.scenario_funding_order;
  select id into s from public.scenarios limit 1;
  if s is not null then raise exception 'FAIL: B sees A''s scenarios'; end if;
  begin
    perform public.save_scenario_funding('94000000-0000-4000-a000-0000000001f9', '[]'::jsonb, '[]'::jsonb);
    raise exception 'FAIL: B saved choices on a scenario they can''t see';
  exception when no_data_found then null;
  end;
end;
$$;

-- Signed out: no access
reset role;
set local role anon;
do $$
begin
  perform 1 from public.scenario_funding_plans;
  raise exception 'FAIL: anon can read the plan choices';
exception when insufficient_privilege then null;
end;
$$;
do $$
begin
  perform public.save_scenario_funding('94000000-0000-4000-a000-0000000001f9', '[]'::jsonb, '[]'::jsonb);
  raise exception 'FAIL: anon can save choices';
exception when insufficient_privilege then null;
end;
$$;

-- Back as A: B changed nothing
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000001f1","role":"authenticated"}', true);
do $$
begin
  if (select count(*) from public.scenario_funding_plans where keep_at_least = 1) <> 0
     or (select count(*) from public.scenario_funding_plans) <> current_setting('test.plans')::bigint
     or (select count(*) from public.scenario_funding_order) <> current_setting('test.order')::bigint then
    raise exception 'FAIL: B changed or deleted A''s choices';
  end if;
end;
$$;

reset role;
select 'shortfall funding tests: ALL PASSED' as result;

rollback;
