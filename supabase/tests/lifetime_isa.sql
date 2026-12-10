-- FAT-97: Lifetime ISAs (investments with wrapper lisa) and personal contributions into them.
-- Run against DEV only: pnpm db:test. One transaction, rolled back at the end. Failed assertions raise and abort.
-- The cross-table asset rules are deferred to commit, so checks run `set constraints all immediate` to see them now.

begin;

insert into auth.users (id, email, aud, role)
values ('00000000-0000-4000-a000-0000000000e2', 'lisa-test-a@example.invalid', 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000e2","role":"authenticated"}', true);

insert into public.clients (id, name) values ('96000000-0000-4000-a000-000000000002', 'LISA household');
insert into public.people (id, client_id, first_name, is_client, date_of_birth, sex) values
  ('97000000-0000-4000-a000-000000000011', '96000000-0000-4000-a000-000000000002', 'Ann', true, '1996-06-15', 'female'),
  ('97000000-0000-4000-a000-000000000012', '96000000-0000-4000-a000-000000000002', 'Bob', true, '1995-01-01', 'male');

do $$
declare
  c      public.cases;
  c2     public.cases;
  base   uuid;
  ann    constant uuid := '97000000-0000-4000-a000-000000000011';
  bob    constant uuid := '97000000-0000-4000-a000-000000000012';
  lisa   public.assets;
  gia    public.assets;
  pot    public.assets;
  pay    public.contributions;
  asset  jsonb;
begin
  if not exists (select 1 from public.asset_types where code = 'lisa' and category = 'investment' and default_growth_key = 'economic.investmentReturn') then
    raise exception 'FAIL: lisa asset type missing';
  end if;

  c := public.create_case('96000000-0000-4000-a000-000000000002', 'Model 2026', '2026-12-01', 2026::smallint);
  select id into base from public.scenarios where case_id = c.id and is_base;
  asset := jsonb_build_object('case_id', c.id, 'client_id', c.client_id, 'value_as_at', '2026-11-01');

  -- a Lifetime ISA saves with its type, base cost 0
  lisa := public.save_investment(null, asset || jsonb_build_object('name', 'Moneybox LISA', 'current_value', 12000),
    jsonb_build_array(jsonb_build_object('person_id', ann, 'share', 1)), jsonb_build_object('wrapper', 'lisa', 'base_cost', 0));
  gia := public.save_investment(null, asset || jsonb_build_object('name', 'GIA', 'current_value', 5000),
    jsonb_build_array(jsonb_build_object('person_id', ann, 'share', 1)), jsonb_build_object('base_cost', 5000));
  pot := public.save_dc_pension(null, asset || jsonb_build_object('name', 'Workplace', 'current_value', 50000), ann, '{}'::jsonb);
  set constraints all immediate;
  set constraints all deferred;
  if lisa.asset_type <> 'lisa' or (select wrapper from public.investment_details where asset_id = lisa.id) <> 'lisa' then raise exception 'FAIL: not saved as a LISA'; end if;

  -- one owner
  begin
    perform public.save_investment(null, asset || jsonb_build_object('name', 'Joint LISA', 'current_value', 1),
      jsonb_build_array(jsonb_build_object('person_id', ann, 'share', 0.5), jsonb_build_object('person_id', bob, 'share', 0.5)),
      jsonb_build_object('wrapper', 'lisa', 'base_cost', 0));
    set constraints all immediate;
    raise exception 'FAIL: a joint LISA';
  exception when check_violation then
    if sqlerrm not like '%asset_ownership_isa_one_owner%' then raise; end if;
  end;
  set constraints all deferred;

  -- a personal contribution into it: £300 a month, rising 2%, with a sale for a first home
  insert into public.contributions (case_id, client_id, person_id, asset_id, method, employee_basis, employee_value, frequency, escalation_type, escalation_rate)
  values (c.id, c.client_id, ann, lisa.id, 'personal_no_relief', 'amount', 300, 'monthly', 'fixed', 0.02) returning * into pay;
  insert into public.scenario_events (case_id, scenario_id, event_type, investment_id, trigger_kind, trigger_value, params)
  values (c.id, base, 'investment_sale', lisa.id, 'tax_year', 2030,
    '{"sell": "all", "amount": null, "endTaxYear": null, "increase": "none", "increaseRate": null, "reason": "first_home"}');

  -- the rules
  begin insert into public.contributions (case_id, client_id, person_id, asset_id, method, employee_basis, employee_value)
    values (c.id, c.client_id, ann, gia.id, 'personal_no_relief', 'amount', 100); raise exception 'FAIL: personal into a GIA';
  exception when check_violation then if sqlerrm not like '%contributions_asset_kind%' then raise; end if; end;
  begin insert into public.contributions (case_id, client_id, person_id, asset_id, method, employee_basis, employee_value)
    values (c.id, c.client_id, ann, pot.id, 'personal_no_relief', 'amount', 100); raise exception 'FAIL: personal into a pension';
  exception when check_violation then if sqlerrm not like '%contributions_asset_kind%' then raise; end if; end;
  begin insert into public.contributions (case_id, client_id, person_id, asset_id, method, employee_basis, employee_value)
    values (c.id, c.client_id, ann, lisa.id, 'relief_at_source', 'amount', 100); raise exception 'FAIL: a pension contribution into a LISA';
  exception when check_violation then if sqlerrm not like '%contributions_asset_kind%' then raise; end if; end;
  begin insert into public.contributions (case_id, client_id, person_id, asset_id, method, employee_basis, employee_value)
    values (c.id, c.client_id, bob, lisa.id, 'personal_no_relief', 'amount', 100); raise exception 'FAIL: into someone else''s LISA';
  exception when check_violation then if sqlerrm not like '%contributions_pot_owner%' then raise; end if; end;
  begin insert into public.contributions (case_id, client_id, person_id, asset_id, method, employee_basis, employee_value, employer_basis, employer_value)
    values (c.id, c.client_id, ann, lisa.id, 'personal_no_relief', 'amount', 100, 'amount', 50); raise exception 'FAIL: an employer part';
  exception when check_violation then if sqlerrm not like '%contributions_%' then raise; end if; end;
  begin insert into public.contributions (case_id, client_id, person_id, asset_id, method, employee_basis, employee_value, employee_amount_is_net)
    values (c.id, c.client_id, ann, lisa.id, 'personal_no_relief', 'amount', 100, true); raise exception 'FAIL: a net amount';
  exception when check_violation then if sqlerrm not like '%contributions_%' then raise; end if; end;
  -- pension contributions still work
  insert into public.contributions (case_id, client_id, person_id, asset_id, method, employee_basis, employee_value)
  values (c.id, c.client_id, ann, pot.id, 'relief_at_source', 'amount', 100);

  -- clone_case copies the LISA, the contribution (pointing at the copy) and the sale's reason
  c2 := public.clone_case(c.id, 'Model 2027', '2027-11-15', 2027::smallint);
  if not exists (
    select 1 from public.contributions k join public.assets a on a.id = k.asset_id
    where k.case_id = c2.id and k.method = 'personal_no_relief' and a.case_id = c2.id and a.asset_type = 'lisa' and k.employee_value = 300
  ) then raise exception 'FAIL: clone_case didn''t copy the LISA contribution'; end if;
  if not exists (select 1 from public.scenario_events e where e.case_id = c2.id and e.params->>'reason' = 'first_home') then
    raise exception 'FAIL: clone_case didn''t copy the sale''s reason';
  end if;

  -- deleting the LISA deletes its contribution and sale
  delete from public.assets where id = lisa.id;
  set constraints all immediate;
  if exists (select 1 from public.contributions where id = pay.id) then raise exception 'FAIL: the contribution outlived its LISA'; end if;
  if exists (select 1 from public.scenario_events where investment_id = lisa.id) then raise exception 'FAIL: the sale outlived its LISA'; end if;
end;
$$;

reset role;
select 'Lifetime ISA tests: ALL PASSED' as result;

rollback;
