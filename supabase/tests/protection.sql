-- FAT-104: protection policies, their lives and changes in each scenario. Run against DEV only: pnpm db:test
-- One transaction, rolled back at the end. Failed assertions raise and abort.

begin;

insert into auth.users (id, email, aud, role)
values ('00000000-0000-4000-a000-0000000000fc', 'pp-test-a@example.invalid', 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000fc","role":"authenticated"}', true);

insert into public.clients (id, name) values ('98000000-0000-4000-a000-0000000000a1', 'Household one');
insert into public.people (id, client_id, first_name, is_client, date_of_birth, sex) values
  ('99000000-0000-4000-a000-0000000000a1', '98000000-0000-4000-a000-0000000000a1', 'Ann', true, '1980-06-15', 'female'),
  ('99000000-0000-4000-a000-0000000000a2', '98000000-0000-4000-a000-0000000000a1', 'Bob', true, '1977-01-10', 'male');

do $$
declare
  c       public.cases;
  c2      public.cases;
  base    public.scenarios;
  alt     public.scenarios;
  ann     constant uuid := '99000000-0000-4000-a000-0000000000a1';
  bob     constant uuid := '99000000-0000-4000-a000-0000000000a2';
  asset   jsonb;
  joint   jsonb;
  home    public.assets;
  mort    public.liabilities;
  job     public.incomes;
  life    jsonb;
  ip      jsonb;
  pol     public.protection_policies;
  ippol   public.protection_policies;
  n       int;
begin
  c := public.create_case('98000000-0000-4000-a000-0000000000a1', 'Model 2026', '2026-12-01', 2026::smallint);
  select * into base from public.scenarios where case_id = c.id and is_base;
  insert into public.scenarios (case_id, name, is_base, sort_order) values (c.id, 'Ann retires early', false, 1) returning * into alt;
  asset := jsonb_build_object('case_id', c.id, 'client_id', c.client_id, 'value_as_at', '2026-11-01');
  joint := jsonb_build_array(jsonb_build_object('person_id', ann, 'share', 0.5), jsonb_build_object('person_id', bob, 'share', 0.5));
  home := public.save_property(null, asset || jsonb_build_object('name', 'Family home', 'current_value', 450000), joint,
    jsonb_build_object('property_use', 'main_residence'), '[]'::jsonb);
  mort := public.save_liability(null, jsonb_build_object('case_id', c.id, 'client_id', c.client_id, 'category', 'mortgage', 'name', 'Example BS',
    'balance', 140000, 'balance_as_at', '2026-04-01', 'interest_rate', 0.04, 'secured_on_asset_id', home.id,
    'repayment_type', 'repayment', 'term_end', '2036-03-01'), joint);
  job := public.save_income(null, jsonb_build_object('case_id', c.id, 'client_id', c.client_id, 'person_id', ann, 'income_type', 'employment',
    'amount', 60000, 'frequency', 'annual', 'escalation_type', 'salary'), null);
  set constraints all immediate;
  set constraints all deferred;

  -- Bob's decreasing term life cover, falling with the mortgage, in trust
  life := jsonb_build_object('case_id', c.id, 'client_id', c.client_id, 'policy_type', 'life', 'life_kind', 'decreasing_term', 'basis', 'single',
    'cover_amount', 140000, 'cover_falls_with', 'mortgage', 'falls_with_liability_id', mort.id, 'end_date', '2036-03-01',
    'premium_amount', 30, 'premium_frequency', 'monthly', 'premium_basis', 'guaranteed', 'in_trust', true, 'payout_to', 'clear_mortgage');
  pol := public.save_protection_policy(null, life, jsonb_build_array(bob));
  if (select count(*) from public.policy_lives where policy_id = pol.id) <> 1 then raise exception 'FAIL: lives not saved'; end if;
  -- replaced as joint, first death
  pol := public.save_protection_policy(pol.id, life || '{"basis":"joint_first"}', jsonb_build_array(ann, bob));
  if (select count(*) from public.policy_lives where policy_id = pol.id) <> 2 then raise exception 'FAIL: joint lives not saved'; end if;

  -- Ann's income protection through her job, to 60
  ip := jsonb_build_object('case_id', c.id, 'client_id', c.client_id, 'policy_type', 'income_protection', 'basis', 'single',
    'benefit_amount', 2500, 'waiting_weeks', 13, 'benefit_period', 'to_age', 'end_age', 60, 'benefit_increase', 'level', 'own_occupation', true,
    'premium_amount', 45, 'premium_frequency', 'monthly', 'premium_basis', 'reviewable', 'employment_income_id', job.id);
  ippol := public.save_protection_policy(null, ip, jsonb_build_array(ann));

  -- the checks
  begin perform public.save_protection_policy(null, life, '[]'::jsonb); raise exception 'FAIL: no lives';
  exception when check_violation then null; end;
  begin perform public.save_protection_policy(null, life || '{"basis":"joint_first"}', jsonb_build_array(ann)); raise exception 'FAIL: joint with one life';
  exception when check_violation then null; end;
  begin perform public.save_protection_policy(null, life || '{"basis":"joint_first"}', jsonb_build_array(ann, ann)); raise exception 'FAIL: joint with the same life twice';
  exception when check_violation then null; end;
  begin perform public.save_protection_policy(null, life || '{"premium_amount":0}', jsonb_build_array(bob)); raise exception 'FAIL: no premium';
  exception when check_violation then null; end;
  begin perform public.save_protection_policy(null, life || '{"life_kind":"whole_of_life"}', jsonb_build_array(bob)); raise exception 'FAIL: whole of life with an end';
  exception when check_violation then null; end;
  begin perform public.save_protection_policy(null, life || '{"cover_falls_with":null,"falls_with_liability_id":null}', jsonb_build_array(bob)); raise exception 'FAIL: decreasing without falling';
  exception when check_violation then null; end;
  begin perform public.save_protection_policy(null, life || '{"cover_falls_with":"rate","falls_with_liability_id":null}', jsonb_build_array(bob)); raise exception 'FAIL: a set rate without the rate';
  exception when check_violation then null; end;
  begin perform public.save_protection_policy(null, life || '{"salary_multiple":4}', jsonb_build_array(bob)); raise exception 'FAIL: a multiple without the job';
  exception when check_violation then null; end;
  begin perform public.save_protection_policy(null, ip || '{"basis":"joint_first"}', jsonb_build_array(ann, bob)); raise exception 'FAIL: joint income protection';
  exception when check_violation then null; end;
  begin perform public.save_protection_policy(null, ip || '{"waiting_weeks":6}', jsonb_build_array(ann)); raise exception 'FAIL: a 6-week wait';
  exception when check_violation then null; end;
  begin perform public.save_protection_policy(null, ip || '{"end_date":"2040-01-01"}', jsonb_build_array(ann)); raise exception 'FAIL: income protection with an end date';
  exception when check_violation then null; end;
  begin perform public.save_protection_policy(null, ip || '{"benefit_increase":"rate"}', jsonb_build_array(ann)); raise exception 'FAIL: a set rate without the rate';
  exception when check_violation then null; end;
  begin perform public.save_protection_policy(null, jsonb_build_object('case_id', c.id, 'client_id', c.client_id, 'policy_type', 'critical_illness',
      'basis', 'joint_second', 'cover_amount', 60000, 'cover_shape', 'level', 'end_date', '2041-03-01',
      'premium_amount', 20, 'premium_frequency', 'monthly', 'premium_basis', 'guaranteed'), jsonb_build_array(ann, bob));
    raise exception 'FAIL: critical illness on the second death';
  exception when check_violation then null; end;

  -- changes in each scenario
  insert into public.scenario_events (case_id, scenario_id, event_type, policy_id, trigger_kind, trigger_value, params) values
    (c.id, alt.id, 'protection_change', pol.id, 'tax_year', 2030, '{"change":"stop_paying"}');
  begin insert into public.scenario_events (case_id, scenario_id, event_type, policy_id, trigger_kind, trigger_value, params)
    values (c.id, alt.id, 'protection_change', pol.id, 'tax_year', 2030, '{"change":"cancel"}'); raise exception 'FAIL: an unknown change';
  exception when check_violation then null; end;
  begin insert into public.scenario_events (case_id, scenario_id, event_type, policy_id, params)
    values (c.id, alt.id, 'protection_change', pol.id, '{"change":"take_out"}'); raise exception 'FAIL: a change with no tax year';
  exception when check_violation then null; end;
  begin insert into public.scenario_events (case_id, scenario_id, event_type, policy_id, liability_id, trigger_kind, trigger_value, params)
    values (c.id, alt.id, 'liability_change', pol.id, mort.id, 'tax_year', 2030, '{"change":"pay_off","paid_from":"cash"}'); raise exception 'FAIL: a policy on another event type';
  exception when check_violation then null; end;

  -- duplicate_scenario copies the change
  perform public.duplicate_scenario(alt.id, 'Ann retires early, copy');
  select count(*) into n from public.scenario_events where case_id = c.id and event_type = 'protection_change';
  if n <> 2 then raise exception 'FAIL: duplicate_scenario left % changes, not 2', n; end if;

  -- clone_case copies the policies, their lives, the copied mortgage and job, and the changes
  c2 := public.clone_case(c.id, 'Model 2027', '2027-12-01', 2027::smallint);
  select count(*) into n from public.protection_policies where case_id = c2.id;
  if n <> 2 then raise exception 'FAIL: % policies copied, not 2', n; end if;
  if exists (select 1 from public.protection_policies p where p.case_id = c2.id and p.policy_type = 'life'
             and (p.falls_with_liability_id is null or not exists (select 1 from public.liabilities l where l.id = p.falls_with_liability_id and l.case_id = c2.id))) then
    raise exception 'FAIL: the copy doesn''t fall with the copied mortgage';
  end if;
  if not exists (select 1 from public.protection_policies p join public.incomes i on i.id = p.employment_income_id
                 where p.case_id = c2.id and i.case_id = c2.id) then
    raise exception 'FAIL: the copy isn''t through the copied job';
  end if;
  select count(*) into n from public.policy_lives where case_id = c2.id;
  if n <> 3 then raise exception 'FAIL: % lives copied, not 3', n; end if;
  select count(*) into n from public.scenario_events e join public.protection_policies p on p.id = e.policy_id where e.case_id = c2.id and p.case_id = c2.id;
  if n <> 2 then raise exception 'FAIL: % changes copied, not 2', n; end if;

  -- deleting the mortgage leaves the policy, not falling with anything named; deleting the policy deletes its lives and changes
  delete from public.liabilities where id = mort.id;
  if (select falls_with_liability_id from public.protection_policies where id = pol.id) is not null then raise exception 'FAIL: mortgage still linked'; end if;
  delete from public.protection_policies where id = pol.id;
  if exists (select 1 from public.policy_lives where policy_id = pol.id) or exists (select 1 from public.scenario_events where policy_id = pol.id) then
    raise exception 'FAIL: lives or changes outlived the policy';
  end if;
end;
$$;

select 'protection tests: ALL PASSED' as result;
rollback;
