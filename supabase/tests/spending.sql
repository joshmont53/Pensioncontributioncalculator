-- FAT-100: spending. Run against DEV only: pnpm db:test
-- One transaction, rolled back at the end. Failed assertions raise and abort.

begin;

insert into auth.users (id, email, aud, role)
values ('00000000-0000-4000-a000-0000000000f7', 'sp-test-a@example.invalid', 'authenticated', 'authenticated'),
       ('00000000-0000-4000-a000-0000000000f8', 'sp-test-b@example.invalid', 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000f7","role":"authenticated"}', true);

insert into public.clients (id, name) values ('98000000-0000-4000-a000-000000000071', 'Household one');
insert into public.people (id, client_id, first_name, is_client, date_of_birth, sex) values
  ('99000000-0000-4000-a000-000000000071', '98000000-0000-4000-a000-000000000071', 'Ann', true, '1980-06-15', 'female'),
  ('99000000-0000-4000-a000-000000000072', '98000000-0000-4000-a000-000000000071', 'Bob', true, '1977-01-10', 'male'),
  ('99000000-0000-4000-a000-000000000073', '98000000-0000-4000-a000-000000000071', 'Cat', false, '2010-03-01', 'female');

do $$
declare
  c     public.cases;
  c2    public.cases;
  base  public.scenarios;
  alt   uuid;
  ann   constant uuid := '99000000-0000-4000-a000-000000000071';
  cat   constant uuid := '99000000-0000-4000-a000-000000000073';
  living public.outgoings;
  car    public.outgoings;
  gift   public.outgoings;
  new_living uuid;
  n     int;
begin
  c := public.create_case('98000000-0000-4000-a000-000000000071', 'Model 2026', '2026-12-01', 2026::smallint);
  select * into base from public.scenarios where case_id = c.id and is_base;

  -- a joint item with a step at retirement and a survivor share
  living := public.save_outgoing(null,
    jsonb_build_object('case_id', c.id, 'client_id', c.client_id, 'kind', 'regular', 'description', 'Household bills',
      'category', 'living_costs', 'is_essential', true, 'amount', 2000, 'frequency', 'monthly', 'escalation_type', 'cpi',
      'survivor_share', 0.7),
    null, null, '[{"from_kind":"retirement","amount":1600}]'::jsonb);
  if living.start_kind <> 'now' or living.end_kind <> 'never' then raise exception 'FAIL: start and end defaults'; end if;
  if (select count(*) from public.outgoing_shares where outgoing_id = living.id) <> 0 then raise exception 'FAIL: joint item has shares'; end if;
  if (select count(*) from public.outgoing_steps where outgoing_id = living.id and from_kind = 'retirement' and amount = 1600) <> 1 then
    raise exception 'FAIL: step not saved';
  end if;

  -- Ann's car every 6 years, to age 75
  car := public.save_outgoing(null,
    jsonb_build_object('case_id', c.id, 'client_id', c.client_id, 'kind', 'repeating', 'description', 'Car',
      'category', 'asset_purchases', 'is_essential', false, 'amount', 25000, 'frequency', 'annual', 'every_years', 6,
      'end_kind', 'age', 'end_age', 75, 'end_age_person_id', ann, 'escalation_type', 'fixed', 'escalation_rate', 0.03),
    ann, null, '[]'::jsonb);
  if (select share from public.outgoing_shares where outgoing_id = car.id and person_id = ann) <> 1 then raise exception 'FAIL: Ann''s share'; end if;

  -- a yearly gift to Cat
  gift := public.save_outgoing(null,
    jsonb_build_object('case_id', c.id, 'client_id', c.client_id, 'kind', 'gift', 'description', 'Help for Cat',
      'category', 'gifts_support', 'is_essential', false, 'amount', 3000, 'frequency', 'annual', 'escalation_type', 'none'),
    null, jsonb_build_object('recipient_person_id', cat, 'treatment', 'annual_exemption'), null);
  if (select treatment from public.gift_details where outgoing_id = gift.id) <> 'annual_exemption' then raise exception 'FAIL: gift details'; end if;

  -- saving again replaces the parts
  perform public.save_outgoing(living.id,
    jsonb_build_object('case_id', c.id, 'client_id', c.client_id, 'kind', 'regular', 'description', 'Household bills',
      'category', 'living_costs', 'is_essential', true, 'amount', 2100, 'frequency', 'monthly', 'escalation_type', 'cpi'),
    ann, null, '[{"from_kind":"tax_year","from_tax_year":2040,"amount":1500},{"from_kind":"age","from_age":80,"person_id":"99000000-0000-4000-a000-000000000071","amount":1200}]'::jsonb);
  if (select count(*) from public.outgoing_steps where outgoing_id = living.id) <> 2 then raise exception 'FAIL: steps not replaced'; end if;
  if (select count(*) from public.outgoing_shares where outgoing_id = living.id) <> 1 then raise exception 'FAIL: shares not replaced'; end if;
  if (select amount from public.outgoings where id = living.id) <> 2100 then raise exception 'FAIL: amount not updated'; end if;

  -- the rules
  begin perform public.save_outgoing(null, jsonb_build_object('case_id', c.id, 'client_id', c.client_id, 'kind', 'one_off', 'description', 'Roof',
      'category', 'housing', 'amount', 9000, 'frequency', 'once'), null, null, null);
    raise exception 'FAIL: a one-off with no year';
  exception when check_violation then null; end;
  begin perform public.save_outgoing(null, jsonb_build_object('case_id', c.id, 'client_id', c.client_id, 'kind', 'regular', 'description', 'Bills',
      'category', 'living_costs', 'amount', 100, 'frequency', 'once', 'start_kind', 'tax_year', 'start_tax_year', 2030), null, null, null);
    raise exception 'FAIL: a regular item paid once';
  exception when check_violation then null; end;
  begin perform public.save_outgoing(null, jsonb_build_object('case_id', c.id, 'client_id', c.client_id, 'kind', 'regular', 'description', 'Bills',
      'category', 'living_costs', 'amount', 100, 'frequency', 'annual', 'escalation_type', 'fixed'), null, null, null);
    raise exception 'FAIL: a fixed rate with no rate';
  exception when check_violation then null; end;
  begin perform public.save_outgoing(null, jsonb_build_object('case_id', c.id, 'client_id', c.client_id, 'kind', 'regular', 'description', 'Bills',
      'category', 'living_costs', 'amount', 100, 'frequency', 'annual', 'start_kind', 'tax_year', 'start_tax_year', 2040,
      'end_kind', 'tax_year', 'end_tax_year', 2030), null, null, null);
    raise exception 'FAIL: ends before it starts';
  exception when check_violation then null; end;
  begin perform public.save_outgoing(null, jsonb_build_object('case_id', c.id, 'client_id', c.client_id, 'kind', 'gift', 'description', 'Gift',
      'category', 'gifts_support', 'amount', 100, 'frequency', 'once', 'start_kind', 'tax_year', 'start_tax_year', 2030), null, null, null);
    raise exception 'FAIL: a gift with no details';
  exception when check_violation then null; end;
  begin perform public.save_outgoing(null, jsonb_build_object('case_id', c.id, 'client_id', c.client_id, 'kind', 'one_off', 'description', 'Roof',
      'category', 'housing', 'amount', 9000, 'frequency', 'once', 'start_kind', 'tax_year', 'start_tax_year', 2030), null, null,
      '[{"from_kind":"tax_year","from_tax_year":2031,"amount":1}]'::jsonb);
    raise exception 'FAIL: steps on a one-off';
  exception when check_violation then null; end;

  -- a scenario change: the car left out; the base gets a lower bill from 2035
  insert into public.scenarios (case_id, name, is_base, sort_order) values (c.id, 'No new car', false, 1) returning id into alt;
  insert into public.scenario_events (case_id, scenario_id, event_type, outgoing_id, params)
  values (c.id, alt, 'spending_change', car.id, '{"change":"left_out","amount":null}');
  insert into public.scenario_events (case_id, scenario_id, event_type, outgoing_id, trigger_kind, trigger_value, params)
  values (c.id, base.id, 'spending_change', living.id, 'tax_year', 2035, '{"change":"amount","amount":1800}');
  begin insert into public.scenario_events (case_id, scenario_id, event_type, outgoing_id, params)
    values (c.id, alt, 'spending_change', living.id, '{"change":"amount","amount":1800}'); raise exception 'FAIL: an amount change with no year';
  exception when check_violation then null; end;
  begin insert into public.scenario_events (case_id, scenario_id, event_type, outgoing_id, trigger_kind, trigger_value, params)
    values (c.id, alt, 'spending_change', living.id, 'tax_year', 2035, '{"change":"cheaper"}'); raise exception 'FAIL: an unknown change';
  exception when check_violation then null; end;
  begin insert into public.scenario_events (case_id, scenario_id, event_type, params)
    values (c.id, alt, 'spending_change', '{"change":"left_out"}'); raise exception 'FAIL: a change with no item';
  exception when check_violation then null; end;

  -- duplicate_scenario copies the changes
  perform public.duplicate_scenario(alt, 'No new car, copy');
  select count(*) into n from public.scenario_events e join public.scenarios s on s.id = e.scenario_id
    where s.case_id = c.id and s.name = 'No new car, copy' and e.event_type = 'spending_change' and e.outgoing_id = car.id;
  if n <> 1 then raise exception 'FAIL: duplicate_scenario copied % spending changes, not 1', n; end if;

  -- clone_case copies the items, their parts and the changes
  c2 := public.clone_case(c.id, 'Model 2027', '2027-12-01', 2027::smallint);
  select count(*) into n from public.outgoings where case_id = c2.id;
  if n <> 3 then raise exception 'FAIL: % items cloned, not 3', n; end if;
  select id into new_living from public.outgoings where case_id = c2.id and description = 'Household bills';
  if (select count(*) from public.outgoing_steps where outgoing_id = new_living) <> 2 then raise exception 'FAIL: steps not cloned'; end if;
  if (select person_id from public.outgoing_shares where outgoing_id = new_living) <> ann then raise exception 'FAIL: shares not cloned'; end if;
  if (select count(*) from public.gift_details g join public.outgoings o on o.id = g.outgoing_id
      where o.case_id = c2.id and g.recipient_person_id = cat) <> 1 then raise exception 'FAIL: gift not cloned'; end if;
  select count(*) into n from public.scenario_events where case_id = c2.id and event_type = 'spending_change';
  if n < 2 then raise exception 'FAIL: % spending changes cloned', n; end if;
  if exists (select 1 from public.scenario_events e join public.outgoings o on o.id = e.outgoing_id
             where e.case_id = c2.id and o.case_id <> c2.id) then raise exception 'FAIL: a cloned change points at the old case'; end if;

  -- deleting an item deletes its parts and changes
  delete from public.outgoings where id = car.id;
  if exists (select 1 from public.scenario_events where outgoing_id = car.id) then raise exception 'FAIL: changes outlived their item'; end if;
  if exists (select 1 from public.outgoing_shares where outgoing_id = car.id) then raise exception 'FAIL: shares outlived their item'; end if;

  -- deleting the case deletes its spending
  delete from public.cases where id = c2.id;
  if exists (select 1 from public.outgoings where case_id = c2.id) then raise exception 'FAIL: spending outlived its case'; end if;
end;
$$;

-- B sees and changes nothing of A's
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000f8","role":"authenticated"}', true);
do $$
begin
  if (select count(*) from public.outgoings) <> 0 or (select count(*) from public.outgoing_steps) <> 0
     or (select count(*) from public.outgoing_shares) <> 0 or (select count(*) from public.gift_details) <> 0 then
    raise exception 'FAIL: B can see A''s spending';
  end if;
  update public.outgoings set amount = 1;
  delete from public.outgoings;
end;
$$;

reset role;
set local role anon;
do $$
begin
  perform 1 from public.outgoings;
  raise exception 'FAIL: anon can read spending';
exception when insufficient_privilege then null;
end;
$$;

reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000f7","role":"authenticated"}', true);
do $$
begin
  if (select count(*) from public.outgoings where amount = 1) <> 0 or (select count(*) from public.outgoings) <> 2 then
    raise exception 'FAIL: B changed A''s spending';
  end if;
end;
$$;

select 'spending tests: ALL PASSED' as result;
rollback;
