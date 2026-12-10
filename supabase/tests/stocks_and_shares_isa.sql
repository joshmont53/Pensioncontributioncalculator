-- FAT-167: stocks and shares ISAs (investments with wrapper isa). Run against DEV only: pnpm db:test
-- One transaction, rolled back at the end. Failed assertions raise and abort.
-- The cross-table rules are deferred to commit, so each check runs `set constraints all immediate`
-- inside a sub-block to see the error now.

begin;

insert into auth.users (id, email, aud, role)
values ('00000000-0000-4000-a000-0000000000e1', 'isa-test-a@example.invalid', 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000e1","role":"authenticated"}', true);

insert into public.clients (id, name) values ('96000000-0000-4000-a000-000000000001', 'ISA household');
insert into public.people (id, client_id, first_name, is_client, date_of_birth, sex) values
  ('97000000-0000-4000-a000-000000000001', '96000000-0000-4000-a000-000000000001', 'Ann', true, '1970-06-15', 'female'),
  ('97000000-0000-4000-a000-000000000002', '96000000-0000-4000-a000-000000000001', 'Bob', true, '1968-01-01', 'male');

do $$
declare
  c      public.cases;
  c2     public.cases;
  base   uuid;
  ann    constant uuid := '97000000-0000-4000-a000-000000000001';
  bob    constant uuid := '97000000-0000-4000-a000-000000000002';
  isa    public.assets;
  gia    public.assets;
  det    public.investment_details;
  asset  jsonb;
  sale   jsonb := '{"sell": "amount", "amount": 5000, "endTaxYear": null, "increase": "none", "increaseRate": null}';
begin
  if not exists (select 1 from public.asset_types where code = 'isa' and category = 'investment' and default_growth_key = 'economic.investmentReturn') then
    raise exception 'FAIL: isa asset type missing';
  end if;

  c := public.create_case('96000000-0000-4000-a000-000000000001', 'Model 2026', '2026-12-01', 2026::smallint);
  select id into base from public.scenarios where case_id = c.id and is_base;
  asset := jsonb_build_object('case_id', c.id, 'client_id', c.client_id, 'value_as_at', '2026-11-01');

  -- save_investment saves an ISA: the type follows the wrapper, the base cost 0
  isa := public.save_investment(null, asset || jsonb_build_object('name', 'Vanguard ISA', 'current_value', 50000),
    jsonb_build_array(jsonb_build_object('person_id', ann, 'share', 1)),
    jsonb_build_object('wrapper', 'isa', 'base_cost', 0, 'yield_rate', 0.02, 'income_treatment', 'reinvest'));
  set constraints all immediate;
  set constraints all deferred;
  if isa.category <> 'investment' or isa.asset_type <> 'isa' then raise exception 'FAIL: not saved as an ISA'; end if;
  select * into det from public.investment_details where asset_id = isa.id;
  if row(det.wrapper, det.base_cost, det.yield_rate) is distinct from row('isa'::text, 0::numeric(14,2), 0.02::numeric(9,6)) then
    raise exception 'FAIL: ISA details not saved';
  end if;

  -- a sale from it, and replacing it keeps the type and the sale
  insert into public.scenario_events (case_id, scenario_id, event_type, investment_id, trigger_kind, trigger_value, params)
  values (c.id, base, 'investment_sale', isa.id, 'tax_year', 2028, sale);
  isa := public.save_investment(isa.id, asset || jsonb_build_object('name', 'Vanguard ISA', 'current_value', 52000),
    jsonb_build_array(jsonb_build_object('person_id', ann, 'share', 1)), jsonb_build_object('wrapper', 'isa', 'base_cost', 0));
  set constraints all immediate;
  set constraints all deferred;
  if isa.asset_type <> 'isa' or (select wrapper from public.investment_details where asset_id = isa.id) <> 'isa' then raise exception 'FAIL: replace changed the type'; end if;
  if (select count(*) from public.scenario_events where investment_id = isa.id) <> 1 then raise exception 'FAIL: replacing the ISA lost its sale'; end if;

  -- an ISA has one owner
  begin
    set constraints all deferred;
    perform public.save_investment(null, asset || jsonb_build_object('name', 'Joint ISA', 'current_value', 1),
      jsonb_build_array(jsonb_build_object('person_id', ann, 'share', 0.5), jsonb_build_object('person_id', bob, 'share', 0.5)),
      jsonb_build_object('wrapper', 'isa', 'base_cost', 0));
    set constraints all immediate;
    raise exception 'FAIL: a joint ISA';
  exception when check_violation then
    if sqlerrm not like '%asset_ownership_isa_one_owner%' then raise; end if;
  end;
  begin
    set constraints all deferred;
    insert into public.asset_ownership (asset_id, case_id, client_id, person_id, share) values (isa.id, c.id, c.client_id, bob, 0.5);
    update public.asset_ownership set share = 0.5 where asset_id = isa.id and person_id = ann;
    set constraints all immediate;
    raise exception 'FAIL: a second ISA owner added';
  exception when check_violation then
    if sqlerrm not like '%asset_ownership_isa_one_owner%' then raise; end if;
  end;

  -- the details must match the type: a GIA's can't be turned into an ISA's, and no other wrapper
  gia := public.save_investment(null, asset || jsonb_build_object('name', 'Joint GIA', 'current_value', 10000),
    jsonb_build_array(jsonb_build_object('person_id', ann, 'share', 0.5), jsonb_build_object('person_id', bob, 'share', 0.5)), jsonb_build_object('base_cost', 8000));
  set constraints all immediate;
  set constraints all deferred;
  begin
    update public.investment_details set wrapper = 'isa' where asset_id = gia.id;
    set constraints all immediate;
    raise exception 'FAIL: a GIA''s details turned into an ISA''s';
  exception when check_violation then
    if sqlerrm not like '%investment_details_wrapper%' then raise; end if;
  end;
  set constraints all deferred;
  begin
    update public.investment_details set wrapper = 'unknown' where asset_id = isa.id;
    raise exception 'FAIL: an unknown wrapper';
  exception when check_violation then
    if sqlerrm not like '%investment_details_wrapper_check%' then raise; end if;
  end;

  -- clone_case copies the ISA as an ISA
  c2 := public.clone_case(c.id, 'Model 2027', '2027-11-15', 2027::smallint);
  if (select count(*) from public.assets a join public.investment_details d on d.asset_id = a.id where a.case_id = c2.id and a.asset_type = 'isa' and d.wrapper = 'isa') <> 1 then
    raise exception 'FAIL: clone_case didn''t copy the ISA';
  end if;
end;
$$;

reset role;
select 'stocks and shares ISA tests: ALL PASSED' as result;

rollback;
