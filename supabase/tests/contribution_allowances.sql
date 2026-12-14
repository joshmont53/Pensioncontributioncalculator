-- FAT-103: unused annual allowance before the case, payments into accounts and bond top-ups. Run against DEV only: pnpm db:test
-- One transaction, rolled back at the end. Failed assertions raise and abort.

begin;

insert into auth.users (id, email, aud, role)
values ('00000000-0000-4000-a000-0000000000fb', 'ca-test-a@example.invalid', 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000fb","role":"authenticated"}', true);

insert into public.clients (id, name) values ('98000000-0000-4000-a000-000000000091', 'Household one');
insert into public.people (id, client_id, first_name, is_client, date_of_birth, sex) values
  ('99000000-0000-4000-a000-000000000091', '98000000-0000-4000-a000-000000000091', 'Ann', true, '1980-06-15', 'female'),
  ('99000000-0000-4000-a000-000000000092', '98000000-0000-4000-a000-000000000091', 'Bob', true, '1977-01-10', 'male');

do $$
declare
  c       public.cases;
  c2      public.cases;
  base    public.scenarios;
  alt     public.scenarios;
  ann     constant uuid := '99000000-0000-4000-a000-000000000091';
  bob     constant uuid := '99000000-0000-4000-a000-000000000092';
  asset   jsonb;
  joint   jsonb;
  one_ann jsonb;
  isa     public.assets;
  gia     public.assets;
  saver   public.assets;
  pot     public.assets;
  bond    public.assets;
  newisa  public.assets;
  pay     jsonb := '{"amount":200,"frequency":"monthly","endTaxYear":null,"increase":"cpi","increaseRate":null,"paidFrom":"surplus"}';
  top     jsonb := '{"premium":50000,"segments":20,"frequency":"one_off","endTaxYear":null}';
  n       int;
begin
  c := public.create_case('98000000-0000-4000-a000-000000000091', 'Model 2026', '2026-12-01', 2026::smallint);
  select * into base from public.scenarios where case_id = c.id and is_base;
  insert into public.scenarios (case_id, name, is_base, sort_order) values (c.id, 'Save more', false, 1) returning * into alt;
  asset := jsonb_build_object('case_id', c.id, 'client_id', c.client_id, 'value_as_at', '2026-11-01');
  joint := jsonb_build_array(jsonb_build_object('person_id', ann, 'share', 0.5), jsonb_build_object('person_id', bob, 'share', 0.5));
  one_ann := jsonb_build_array(jsonb_build_object('person_id', ann, 'share', 1));
  isa   := public.save_investment(null, asset || '{"name":"Ann ISA","current_value":20000}', one_ann, '{"wrapper":"isa","base_cost":0}');
  gia   := public.save_investment(null, asset || '{"name":"Joint GIA","current_value":10000}', joint, '{"wrapper":"gia","base_cost":10000}');
  saver := public.save_cash_account(null, asset || '{"name":"Joint saver","current_value":5000}', joint, '{}'::jsonb);
  pot   := public.save_dc_pension(null, asset || '{"name":"Ann SIPP","current_value":50000}', ann, '{}'::jsonb);
  bond  := public.save_bond(null, asset || '{"name":"Ann bond","current_value":100000}', one_ann, '{"wrapper":"onshore_bond"}',
    '[{"premium_date":"2020-07-01","amount":100000,"segments":100}]'::jsonb);
  newisa := public.save_investment(null, asset || jsonb_build_object('name', 'New ISA', 'current_value', 0, 'scenario_id', alt.id), one_ann, '{"wrapper":"isa","base_cost":0}');

  -- unused annual allowance before the case: blank or an amount, never negative
  insert into public.case_person_profiles (case_id, client_id, person_id, unused_aa1, unused_aa3)
  values (c.id, c.client_id, ann, 12000, 0);
  begin update public.case_person_profiles set unused_aa2 = -1 where case_id = c.id and person_id = ann; raise exception 'FAIL: negative unused allowance';
  exception when check_violation then null; end;

  -- payments: into Ann's ISA (hers), the joint GIA and saver (joint), and a top-up of her bond
  insert into public.scenario_events (case_id, scenario_id, event_type, person_id, target_asset_id, trigger_kind, trigger_value, params) values
    (c.id, base.id, 'account_payment', ann, isa.id, 'tax_year', 2026, pay),
    (c.id, base.id, 'account_payment', null, gia.id, 'tax_year', 2026, pay || '{"paidFrom":"cash","frequency":"annual","amount":5000,"endTaxYear":2030}'),
    (c.id, alt.id, 'account_payment', null, saver.id, 'tax_year', 2027, pay || '{"increase":"fixed","increaseRate":0.02}'),
    (c.id, alt.id, 'account_payment', ann, newisa.id, 'tax_year', 2027, pay),
    (c.id, alt.id, 'bond_top_up', ann, bond.id, 'tax_year', 2027, top);
  set constraints all immediate;
  set constraints all deferred;

  -- the rules
  begin insert into public.scenario_events (case_id, scenario_id, event_type, person_id, target_asset_id, trigger_kind, trigger_value, params)
    values (c.id, base.id, 'account_payment', ann, isa.id, 'tax_year', 2026, pay || '{"amount":0}'); raise exception 'FAIL: no amount';
  exception when check_violation then null; end;
  begin insert into public.scenario_events (case_id, scenario_id, event_type, person_id, target_asset_id, trigger_kind, trigger_value, params)
    values (c.id, base.id, 'account_payment', ann, isa.id, 'tax_year', 2026, pay || '{"paidFrom":"investments"}'); raise exception 'FAIL: paid from';
  exception when check_violation then null; end;
  begin insert into public.scenario_events (case_id, scenario_id, event_type, person_id, target_asset_id, trigger_kind, trigger_value, params)
    values (c.id, base.id, 'account_payment', ann, isa.id, 'tax_year', 2026, pay || '{"endTaxYear":2025}'); raise exception 'FAIL: last year before the first';
  exception when check_violation then null; end;
  begin insert into public.scenario_events (case_id, scenario_id, event_type, person_id, target_asset_id, params)
    values (c.id, base.id, 'account_payment', ann, isa.id, pay); raise exception 'FAIL: no first year';
  exception when check_violation then null; end;
  begin insert into public.scenario_events (case_id, scenario_id, event_type, person_id, target_asset_id, trigger_kind, trigger_value, params)
    values (c.id, base.id, 'bond_top_up', ann, bond.id, 'tax_year', 2026, top || '{"segments":0}'); raise exception 'FAIL: no segments';
  exception when check_violation then null; end;
  begin
    insert into public.scenario_events (case_id, scenario_id, event_type, person_id, target_asset_id, trigger_kind, trigger_value, params)
    values (c.id, base.id, 'account_payment', ann, pot.id, 'tax_year', 2026, pay);
    set constraints all immediate; raise exception 'FAIL: a payment into a pension';
  exception when check_violation then null; end;
  set constraints all deferred;
  begin
    insert into public.scenario_events (case_id, scenario_id, event_type, person_id, target_asset_id, trigger_kind, trigger_value, params)
    values (c.id, base.id, 'bond_top_up', ann, isa.id, 'tax_year', 2026, top);
    set constraints all immediate; raise exception 'FAIL: a top-up into an ISA';
  exception when check_violation then null; end;
  set constraints all deferred;
  begin
    insert into public.scenario_events (case_id, scenario_id, event_type, person_id, target_asset_id, trigger_kind, trigger_value, params)
    values (c.id, base.id, 'account_payment', bob, isa.id, 'tax_year', 2026, pay);
    set constraints all immediate; raise exception 'FAIL: Bob pays into Ann''s ISA';
  exception when check_violation then null; end;
  set constraints all deferred;
  begin
    insert into public.scenario_events (case_id, scenario_id, event_type, person_id, target_asset_id, trigger_kind, trigger_value, params)
    values (c.id, base.id, 'account_payment', null, isa.id, 'tax_year', 2026, pay);
    set constraints all immediate; raise exception 'FAIL: a joint payer for a plan with one owner';
  exception when check_violation then null; end;
  set constraints all deferred;
  begin
    insert into public.scenario_events (case_id, scenario_id, event_type, person_id, target_asset_id, trigger_kind, trigger_value, params)
    values (c.id, base.id, 'account_payment', ann, newisa.id, 'tax_year', 2026, pay);
    set constraints all immediate; raise exception 'FAIL: paying into another scenario''s plan';
  exception when check_violation then null; end;
  set constraints all deferred;

  -- clone_case copies the unused allowance and the payments, into the copied plans
  c2 := public.clone_case(c.id, 'Model 2027', '2027-12-01', 2027::smallint);
  if (select unused_aa1 from public.case_person_profiles where case_id = c2.id and person_id = ann) <> 12000
     or (select unused_aa2 from public.case_person_profiles where case_id = c2.id and person_id = ann) is not null then
    raise exception 'FAIL: unused allowance not copied';
  end if;
  select count(*) into n from public.scenario_events e join public.assets a on a.id = e.target_asset_id
  where e.case_id = c2.id and e.event_type in ('account_payment', 'bond_top_up') and a.case_id = c2.id;
  if n <> 5 then raise exception 'FAIL: % payments copied, not 5', n; end if;
  if exists (select 1 from public.scenario_events e join public.assets a on a.id = e.target_asset_id join public.scenarios s on s.id = e.scenario_id
             where e.case_id = c2.id and a.scenario_id is not null and a.scenario_id <> s.id) then
    raise exception 'FAIL: a copied payment into another scenario''s plan';
  end if;

  -- deleting a plan deletes what's paid into it
  delete from public.assets where id = gia.id;
  if exists (select 1 from public.scenario_events where target_asset_id = gia.id) then raise exception 'FAIL: payments outlived their plan'; end if;
end;
$$;

select 'contribution allowances tests: ALL PASSED' as result;
rollback;
