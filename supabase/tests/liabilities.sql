-- FAT-101: mortgages, loans and credit. Run against DEV only: pnpm db:test
-- One transaction, rolled back at the end. Failed assertions raise and abort.

begin;

insert into auth.users (id, email, aud, role)
values ('00000000-0000-4000-a000-0000000000f9', 'li-test-a@example.invalid', 'authenticated', 'authenticated'),
       ('00000000-0000-4000-a000-0000000000fa', 'li-test-b@example.invalid', 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000f9","role":"authenticated"}', true);

insert into public.clients (id, name) values ('98000000-0000-4000-a000-000000000081', 'Household one');
insert into public.people (id, client_id, first_name, is_client, date_of_birth, sex) values
  ('99000000-0000-4000-a000-000000000081', '98000000-0000-4000-a000-000000000081', 'Ann', true, '1980-06-15', 'female'),
  ('99000000-0000-4000-a000-000000000082', '98000000-0000-4000-a000-000000000081', 'Bob', true, '1977-01-10', 'male');

do $$
declare
  c      public.cases;
  c2     public.cases;
  base   public.scenarios;
  alt    uuid;
  ann    constant uuid := '99000000-0000-4000-a000-000000000081';
  bob    constant uuid := '99000000-0000-4000-a000-000000000082';
  home   public.assets;
  saver  public.assets;
  mort   public.liabilities;
  card   public.liabilities;
  joint  jsonb;
  asset  jsonb;
  m      jsonb;
  new_m  public.liabilities;
  n      int;
begin
  c := public.create_case('98000000-0000-4000-a000-000000000081', 'Model 2026', '2026-12-01', 2026::smallint);
  select * into base from public.scenarios where case_id = c.id and is_base;
  asset := jsonb_build_object('case_id', c.id, 'client_id', c.client_id, 'value_as_at', '2026-11-01');
  joint := jsonb_build_array(jsonb_build_object('person_id', ann, 'share', 0.5), jsonb_build_object('person_id', bob, 'share', 0.5));
  home := public.save_property(null, asset || jsonb_build_object('name', 'Family home', 'current_value', 450000), joint,
    jsonb_build_object('property_use', 'main_residence'), '[]'::jsonb);
  saver := public.save_cash_account(null, asset || jsonb_build_object('name', 'Offset saver', 'current_value', 20000), joint,
    jsonb_build_object('account_type', 'easy_access'));
  set constraints all immediate;
  set constraints all deferred;

  -- a joint repayment mortgage, fixed then the base rate plus a margin, offset against savings
  m := jsonb_build_object('case_id', c.id, 'client_id', c.client_id, 'category', 'mortgage', 'name', 'Example Building Society',
    'balance', 115000, 'balance_as_at', '2026-04-01', 'interest_rate', 0.039, 'secured_on_asset_id', home.id,
    'repayment_type', 'repayment', 'term_end', '2036-03-01', 'fixed_until', '2028-06-01', 'reversion', 'base', 'reversion_margin', 0.015,
    'erc_rate', 0.03, 'offset_asset_id', saver.id);
  mort := public.save_liability(null, m, joint);
  if mort.cleared_monthly or mort.monthly_payment is not null then raise exception 'FAIL: defaults'; end if;
  if (select count(*) from public.liability_ownership where liability_id = mort.id) <> 2 then raise exception 'FAIL: borrowers not saved'; end if;

  -- Ann's credit card, cleared every month
  card := public.save_liability(null, jsonb_build_object('case_id', c.id, 'client_id', c.client_id, 'category', 'credit_card', 'name', 'Credit card',
    'balance', 2400, 'balance_as_at', '2026-04-01', 'interest_rate', 0.239, 'cleared_monthly', true),
    jsonb_build_array(jsonb_build_object('person_id', ann, 'share', 1)));

  -- saving again replaces the borrowers
  mort := public.save_liability(mort.id, m || '{"monthly_payment": 1160}', jsonb_build_array(jsonb_build_object('person_id', bob, 'share', 1)));
  if mort.monthly_payment <> 1160 then raise exception 'FAIL: payment not updated'; end if;
  if (select person_id from public.liability_ownership where liability_id = mort.id) <> bob then raise exception 'FAIL: borrowers not replaced'; end if;
  mort := public.save_liability(mort.id, m, joint);

  -- the rules
  begin perform public.save_liability(null, m, '[]'::jsonb); raise exception 'FAIL: no borrowers';
  exception when check_violation then null; end;
  begin perform public.save_liability(null, m, jsonb_build_array(jsonb_build_object('person_id', ann, 'share', 0.6))); raise exception 'FAIL: shares not adding up';
  exception when check_violation then null; end;
  begin perform public.save_liability(null, m - 'term_end', joint); raise exception 'FAIL: a mortgage with no term';
  exception when check_violation then null; end;
  begin perform public.save_liability(null, m || '{"repayment_type": "part_and_part"}', joint); raise exception 'FAIL: part and part with no interest-only part';
  exception when check_violation then null; end;
  begin perform public.save_liability(null, m - 'reversion_margin', joint); raise exception 'FAIL: following the base rate with no margin';
  exception when check_violation then null; end;
  begin perform public.save_liability(null, m - 'fixed_until', joint); raise exception 'FAIL: a reversion with no fixed period';
  exception when check_violation then null; end;
  begin perform public.save_liability(null, jsonb_build_object('case_id', c.id, 'client_id', c.client_id, 'category', 'personal_loan', 'name', 'Loan',
      'balance', 5000, 'balance_as_at', '2026-04-01', 'interest_rate', 0.07), joint); raise exception 'FAIL: a loan with no payment';
  exception when check_violation then null; end;
  begin perform public.save_liability(null, jsonb_build_object('case_id', c.id, 'client_id', c.client_id, 'category', 'personal_loan', 'name', 'Loan',
      'balance', 5000, 'balance_as_at', '2026-04-01', 'interest_rate', 0.07, 'monthly_payment', 200, 'cleared_monthly', true), joint);
    raise exception 'FAIL: a loan cleared every month';
  exception when check_violation then null; end;
  begin perform public.save_liability(null, jsonb_build_object('case_id', c.id, 'client_id', c.client_id, 'category', 'car_finance', 'name', 'Car',
      'balance', 5000, 'balance_as_at', '2026-04-01', 'interest_rate', 0.07, 'monthly_payment', 200, 'secured_on_asset_id', home.id), joint);
    raise exception 'FAIL: a loan secured on a property';
  exception when check_violation then null; end;

  -- scenario changes
  insert into public.scenarios (case_id, name, is_base, sort_order) values (c.id, 'Downsize at 70', false, 1) returning id into alt;
  insert into public.scenario_events (case_id, scenario_id, event_type, liability_id, trigger_kind, trigger_value, params)
  values (c.id, alt, 'liability_change', mort.id, 'tax_year', 2030, '{"change":"pay_off","paidFrom":"cash"}'),
         (c.id, base.id, 'liability_change', mort.id, 'tax_year', 2028, '{"change":"remortgage","rate":0.045}');
  begin insert into public.scenario_events (case_id, scenario_id, event_type, liability_id, trigger_kind, trigger_value, params)
    values (c.id, alt, 'liability_change', mort.id, 'tax_year', 2030, '{"change":"overpay","paidFrom":"cash"}'); raise exception 'FAIL: an overpayment with no amount';
  exception when check_violation then null; end;
  begin insert into public.scenario_events (case_id, scenario_id, event_type, liability_id, params)
    values (c.id, alt, 'liability_change', mort.id, '{"change":"move_with_home"}'); raise exception 'FAIL: a change with no year';
  exception when check_violation then null; end;
  begin insert into public.scenario_events (case_id, scenario_id, event_type, liability_id, trigger_kind, trigger_value, params)
    values (c.id, alt, 'liability_change', mort.id, 'tax_year', 2030, '{"change":"remortgage"}'); raise exception 'FAIL: a remortgage with no rate';
  exception when check_violation then null; end;
  begin insert into public.scenario_events (case_id, scenario_id, event_type, trigger_kind, trigger_value, params)
    values (c.id, alt, 'liability_change', 'tax_year', 2030, '{"change":"move_with_home"}'); raise exception 'FAIL: a change with no liability';
  exception when check_violation then null; end;

  -- duplicate_scenario copies the changes
  perform public.duplicate_scenario(alt, 'Downsize, copy');
  select count(*) into n from public.scenario_events e join public.scenarios s on s.id = e.scenario_id
    where s.case_id = c.id and s.name = 'Downsize, copy' and e.event_type = 'liability_change' and e.liability_id = mort.id;
  if n <> 1 then raise exception 'FAIL: duplicate_scenario copied % changes, not 1', n; end if;

  -- clone_case copies the liabilities, their borrowers, links and changes
  c2 := public.clone_case(c.id, 'Model 2027', '2027-12-01', 2027::smallint);
  select count(*) into n from public.liabilities where case_id = c2.id;
  if n <> 2 then raise exception 'FAIL: % liabilities cloned, not 2', n; end if;
  select * into new_m from public.liabilities where case_id = c2.id and category = 'mortgage';
  if (select case_id from public.assets where id = new_m.secured_on_asset_id) <> c2.id then raise exception 'FAIL: secured property not mapped'; end if;
  if (select case_id from public.assets where id = new_m.offset_asset_id) <> c2.id then raise exception 'FAIL: offset account not mapped'; end if;
  if (select count(*) from public.liability_ownership where liability_id = new_m.id) <> 2 then raise exception 'FAIL: borrowers not cloned'; end if;
  select count(*) into n from public.scenario_events where case_id = c2.id and event_type = 'liability_change' and liability_id = new_m.id;
  if n < 2 then raise exception 'FAIL: % changes cloned', n; end if;

  -- deleting the property leaves the mortgage unsecured
  delete from public.assets where id = home.id;
  if (select secured_on_asset_id from public.liabilities where id = mort.id) is not null then raise exception 'FAIL: still secured on a deleted property'; end if;

  -- deleting a liability deletes its borrowers and changes
  delete from public.liabilities where id = mort.id;
  if exists (select 1 from public.scenario_events where liability_id = mort.id) then raise exception 'FAIL: changes outlived their liability'; end if;
  if exists (select 1 from public.liability_ownership where liability_id = mort.id) then raise exception 'FAIL: borrowers outlived their liability'; end if;

  -- deleting the case deletes its liabilities
  delete from public.cases where id = c2.id;
  if exists (select 1 from public.liabilities where case_id = c2.id) then raise exception 'FAIL: liabilities outlived their case'; end if;
end;
$$;

-- B sees and changes nothing of A's
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000fa","role":"authenticated"}', true);
do $$
begin
  if (select count(*) from public.liabilities) <> 0 or (select count(*) from public.liability_ownership) <> 0 then
    raise exception 'FAIL: B can see A''s liabilities';
  end if;
  update public.liabilities set balance = 1;
  delete from public.liabilities;
end;
$$;

reset role;
set local role anon;
do $$
begin
  perform 1 from public.liabilities;
  raise exception 'FAIL: anon can read liabilities';
exception when insufficient_privilege then null;
end;
$$;

reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000f9","role":"authenticated"}', true);
do $$
begin
  if (select count(*) from public.liabilities where balance = 1) <> 0 or (select count(*) from public.liabilities) <> 1 then
    raise exception 'FAIL: B changed A''s liabilities';
  end if;
end;
$$;

select 'liabilities tests: ALL PASSED' as result;
rollback;
