-- FAT-78: properties (assets in category property, with property_details) and rental
-- incomes (incomes + rental_details). Run against DEV only: pnpm db:test
-- One transaction, rolled back at the end. Failed assertions raise and abort.
-- The cross-table rules are deferred to commit, so each check runs `set constraints all immediate`
-- inside a sub-block to see the error now.

begin;

insert into auth.users (id, email, aud, role)
values ('00000000-0000-4000-a000-0000000000e1', 'property-test-a@example.invalid', 'authenticated', 'authenticated'),
       ('00000000-0000-4000-a000-0000000000e2', 'property-test-b@example.invalid', 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000e1","role":"authenticated"}', true);

insert into public.clients (id, name) values
  ('94000000-0000-4000-a000-000000000001', 'Household one'),
  ('94000000-0000-4000-a000-000000000002', 'Household two');
insert into public.people (id, client_id, first_name, is_client, date_of_birth, sex) values
  ('95000000-0000-4000-a000-000000000001', '94000000-0000-4000-a000-000000000001', 'Ann', true, '1970-06-15', 'female'),
  ('95000000-0000-4000-a000-000000000003', '94000000-0000-4000-a000-000000000001', 'Bob', true, '1968-01-01', 'male'),
  ('95000000-0000-4000-a000-000000000002', '94000000-0000-4000-a000-000000000002', 'Zed', true, '1960-01-01', 'male');

do $$
declare
  c      public.cases;
  c2     public.cases;
  other  public.cases;
  ann    constant uuid := '95000000-0000-4000-a000-000000000001';
  bob    constant uuid := '95000000-0000-4000-a000-000000000003';
  btl    public.assets;
  home   public.assets;
  cash   public.assets;
  far    public.assets;
  rent   public.incomes;
  det    public.property_details;
  rd     public.rental_details;
  asset  jsonb;
  both_  jsonb;
  inc    jsonb;
begin
  if not exists (select 1 from public.asset_types where code = 'property' and category = 'property' and default_growth_key = 'economic.propertyGrowth') then
    raise exception 'FAIL: property asset type missing';
  end if;

  c := public.create_case('94000000-0000-4000-a000-000000000001', 'Model 2026', '2026-12-01', 2026::smallint);
  asset := jsonb_build_object('case_id', c.id, 'client_id', c.client_id, 'value_as_at', '2026-11-01');
  both_ := jsonb_build_array(jsonb_build_object('person_id', ann, 'share', 0.7), jsonb_build_object('person_id', bob, 'share', 0.3));

  -- save_property writes the asset, its owners and its details: a buy-to-let owned 70/30
  btl := public.save_property(null, asset || jsonb_build_object('name', 'Flat 2', 'current_value', 250000, 'growth_rate', 0.025), both_,
    jsonb_build_object('property_use', 'buy_to_let', 'purchase_price', 180000, 'purchase_date', '2015-03-20', 'purchase_costs', 6500, 'annual_finance_costs', 6000));
  set constraints all immediate;
  set constraints all deferred;
  if btl.category <> 'property' or btl.asset_type <> 'property' or btl.growth_rate <> 0.025 or btl.annual_charge is not null then
    raise exception 'FAIL: not saved as a property';
  end if;
  if (select array_agg(row(person_id, share)::text order by share desc) from public.asset_ownership where asset_id = btl.id)
     is distinct from array[row(ann, 0.7::numeric(7,6))::text, row(bob, 0.3::numeric(7,6))::text] then
    raise exception 'FAIL: owners not saved';
  end if;
  select * into det from public.property_details where asset_id = btl.id;
  if row(det.property_use, det.purchase_price, det.purchase_date, det.purchase_costs, det.joint_tenancy, det.case_id, det.annual_finance_costs)
     is distinct from row('buy_to_let'::text, 180000::numeric(14,2), '2015-03-20'::date, 6500::numeric(14,2), false, c.id, 6000::numeric(14,2)) then
    raise exception 'FAIL: details not saved';
  end if;

  -- the home, joint tenants 50/50, nothing about the purchase; then replaced
  home := public.save_property(null, asset || jsonb_build_object('name', 'Home', 'current_value', 600000),
    jsonb_build_array(jsonb_build_object('person_id', ann, 'share', 0.5), jsonb_build_object('person_id', bob, 'share', 0.5)),
    jsonb_build_object('property_use', 'main_residence', 'joint_tenancy', true));
  set constraints all immediate;
  set constraints all deferred;
  home := public.save_property(home.id, asset || jsonb_build_object('name', 'Home', 'current_value', 610000),
    jsonb_build_array(jsonb_build_object('person_id', ann, 'share', 1)), jsonb_build_object('property_use', 'main_residence'));
  set constraints all immediate;
  set constraints all deferred;
  if (select row(a.current_value, a.growth_rate, d.joint_tenancy, (select count(*) from public.asset_ownership where asset_id = a.id), d.annual_finance_costs)
      from public.assets a join public.property_details d on d.asset_id = a.id where a.id = home.id)
     is distinct from row(610000::numeric(14,2), null::numeric(9,6), false, 1::bigint, 0::numeric(14,2)) then
    raise exception 'FAIL: replace wrong';
  end if;

  -- a cash account's id can't be saved as a property
  cash := public.save_cash_account(null, asset || jsonb_build_object('name', 'Saver', 'current_value', 1000),
    jsonb_build_array(jsonb_build_object('person_id', ann, 'share', 1)), '{}'::jsonb);
  begin
    set constraints all deferred;
    perform public.save_property(cash.id, asset || jsonb_build_object('name', 'X', 'current_value', 1),
      jsonb_build_array(jsonb_build_object('person_id', ann, 'share', 1)), jsonb_build_object('property_use', 'land'));
    raise exception 'FAIL: a cash account saved as a property';
  exception when no_data_found then null;
  end;

  -- the rules across the tables
  begin
    set constraints all deferred;
    perform public.save_property(null, asset || jsonb_build_object('name', 'X', 'current_value', 1),
      jsonb_build_array(jsonb_build_object('person_id', ann, 'share', 0.7), jsonb_build_object('person_id', bob, 'share', 0.3)),
      jsonb_build_object('property_use', 'second_home', 'joint_tenancy', true));
    set constraints all immediate;
    raise exception 'FAIL: joint tenants in unequal shares';
  exception when check_violation then
    if sqlerrm not like '%property_details_joint_tenancy%' then raise; end if;
  end;
  begin
    set constraints all deferred;
    perform public.save_property(null, asset || jsonb_build_object('name', 'X', 'current_value', 1),
      jsonb_build_array(jsonb_build_object('person_id', ann, 'share', 1)), jsonb_build_object('property_use', 'second_home', 'joint_tenancy', true));
    set constraints all immediate;
    raise exception 'FAIL: joint tenancy with one owner';
  exception when check_violation then
    if sqlerrm not like '%property_details_joint_tenancy%' then raise; end if;
  end;
  begin
    set constraints all deferred;
    perform public.save_property(null, asset || jsonb_build_object('name', 'X', 'current_value', 1),
      jsonb_build_array(jsonb_build_object('person_id', ann, 'share', 1)), jsonb_build_object('property_use', 'land', 'purchase_date', '2026-11-02'));
    set constraints all immediate;
    raise exception 'FAIL: bought after the valuation date';
  exception when check_violation then
    if sqlerrm not like '%property_details_purchase_date%' then raise; end if;
  end;
  begin
    set constraints all deferred;
    update public.assets set annual_charge = 0.01 where id = btl.id;
    set constraints all immediate;
    raise exception 'FAIL: a charge on a property';
  exception when check_violation then
    if sqlerrm not like '%property_details_no_charge%' then raise; end if;
  end;
  begin
    set constraints all deferred;
    delete from public.property_details where asset_id = btl.id;
    set constraints all immediate;
    raise exception 'FAIL: a property without details';
  exception when check_violation then
    if sqlerrm not like '%property_details_required%' then raise; end if;
  end;

  -- column rules
  set constraints all deferred;
  begin update public.property_details set property_use = 'castle' where asset_id = btl.id; raise exception 'FAIL: unknown use';
  exception when check_violation then null; end;
  begin update public.property_details set purchase_price = -1 where asset_id = btl.id; raise exception 'FAIL: negative price';
  exception when check_violation then null; end;
  begin
    insert into public.property_details (asset_id, case_id, category, property_use) values (cash.id, c.id, 'cash', 'land');
    raise exception 'FAIL: details for another category';
  exception when check_violation then null; end;

  -- a rental income: no person, its property, void months and expenses, rising with rental growth
  inc := jsonb_build_object('case_id', c.id, 'client_id', c.client_id, 'income_type', 'rental', 'amount', 1200, 'frequency', 'monthly',
    'escalation_type', 'rental', 'description', 'Flat 2 rent');
  rent := public.save_income(null, inc, jsonb_build_object('property_asset_id', btl.id, 'void_months', 1, 'annual_expenses', 2400));
  set constraints all immediate;
  set constraints all deferred;
  select * into rd from public.rental_details where income_id = rent.id;
  if rent.person_id is not null or rent.escalation_type <> 'rental'
     or row(rd.property_asset_id, rd.void_months, rd.annual_expenses, rd.case_id, rd.rent_a_room) is distinct from row(btl.id, 1::numeric(4,2), 2400::numeric(14,2), c.id, false) then
    raise exception 'FAIL: rental income not saved';
  end if;
  -- a room let in the home (FAT-79)
  rent := public.save_income(rent.id, inc, jsonb_build_object('property_asset_id', btl.id, 'rent_a_room', true));
  set constraints all immediate;
  set constraints all deferred;
  if not (select rent_a_room from public.rental_details where income_id = rent.id) then raise exception 'FAIL: rent_a_room not saved'; end if;
  -- a gross yield on the property's value (FAT-163)
  rent := public.save_income(rent.id, inc || jsonb_build_object('amount', 0), jsonb_build_object('property_asset_id', btl.id, 'gross_yield', 0.05));
  set constraints all immediate;
  set constraints all deferred;
  if (select gross_yield from public.rental_details where income_id = rent.id) is distinct from 0.05::numeric(6,4) then raise exception 'FAIL: gross_yield not saved'; end if;
  -- replaced: the setting's void months (null), no expenses, not rent-a-room
  rent := public.save_income(rent.id, inc || jsonb_build_object('amount', 1250), jsonb_build_object('property_asset_id', btl.id));
  set constraints all immediate;
  set constraints all deferred;
  if (select row(i.amount, r.void_months, r.annual_expenses, r.rent_a_room, r.gross_yield) from public.incomes i join public.rental_details r on r.income_id = i.id where i.id = rent.id)
     is distinct from row(1250::numeric(14,2), null::numeric(4,2), 0::numeric(14,2), false, null::numeric(6,4)) then
    raise exception 'FAIL: rental income not replaced';
  end if;
  update public.rental_details set rent_a_room = true, gross_yield = 0.045 where income_id = rent.id;

  begin
    set constraints all deferred;
    perform public.save_income(null, inc, null);
    set constraints all immediate;
    raise exception 'FAIL: a rental income without its property';
  exception when check_violation then
    if sqlerrm not like '%rental_details_required%' then raise; end if;
  end;
  begin
    set constraints all deferred;
    perform public.save_income(null, inc || jsonb_build_object('person_id', ann), jsonb_build_object('property_asset_id', btl.id));
    raise exception 'FAIL: a rental income with a person';
  exception when check_violation then
    if sqlerrm not like '%incomes_rental_no_person%' then raise; end if;
  end;
  begin
    set constraints all deferred;
    perform public.save_income(null, inc, jsonb_build_object('property_asset_id', cash.id));
    raise exception 'FAIL: rent from a cash account';
  exception when foreign_key_violation then null;
  end;
  other := public.create_case('94000000-0000-4000-a000-000000000001', 'Another model', '2026-12-01', 2026::smallint);
  far := public.save_property(null, jsonb_build_object('case_id', other.id, 'client_id', other.client_id, 'value_as_at', '2026-11-01', 'name', 'Elsewhere', 'current_value', 1),
    jsonb_build_array(jsonb_build_object('person_id', ann, 'share', 1)), jsonb_build_object('property_use', 'buy_to_let'));
  set constraints all immediate;
  set constraints all deferred;
  begin
    perform public.save_income(null, inc, jsonb_build_object('property_asset_id', far.id));
    raise exception 'FAIL: rent from another case''s property';
  exception when foreign_key_violation then null;
  end;
  begin update public.rental_details set void_months = 12.5 where income_id = rent.id; raise exception 'FAIL: more than 12 void months';
  exception when check_violation then null; end;
  begin update public.rental_details set annual_expenses = -1 where income_id = rent.id; raise exception 'FAIL: negative expenses';
  exception when check_violation then null; end;
  begin update public.rental_details set gross_yield = 0 where income_id = rent.id; raise exception 'FAIL: a zero yield';
  exception when check_violation then null; end;
  begin update public.rental_details set gross_yield = 1.5 where income_id = rent.id; raise exception 'FAIL: a yield over 1 (100 per cent)';
  exception when check_violation then null; end;
  begin
    update public.incomes set escalation_type = 'house_prices' where id = rent.id;
    raise exception 'FAIL: unknown escalation';
  exception when check_violation then null; end;

  -- a property with rent can't be deleted until the rent is
  begin
    delete from public.assets where id = btl.id;
    set constraints all immediate;
    raise exception 'FAIL: deleted a property that has rent';
  exception when foreign_key_violation then null;
  end;
  set constraints all deferred;

  -- Section 24 (FAT-80): finance costs can't be negative; each person's brought-forward figure defaults to 0
  begin update public.property_details set annual_finance_costs = -1 where asset_id = btl.id; raise exception 'FAIL: negative finance costs';
  exception when check_violation then null; end;
  insert into public.case_person_profiles (case_id, client_id, person_id) values (c.id, c.client_id, ann)
  on conflict (case_id, person_id) do nothing;
  if (select section24_finance_costs_bf from public.case_person_profiles where case_id = c.id and person_id = ann) <> 0 then
    raise exception 'FAIL: section24_finance_costs_bf default';
  end if;
  begin update public.case_person_profiles set section24_finance_costs_bf = -1 where case_id = c.id and person_id = ann; raise exception 'FAIL: negative brought forward';
  exception when check_violation then null; end;
  update public.case_person_profiles set section24_finance_costs_bf = 1500 where case_id = c.id and person_id = ann;

  -- clone_case copies each property with its owners and details, and the rent pointing at the copied property
  c2 := public.clone_case(c.id, 'Model 2027', '2027-11-15', 2027::smallint);
  set constraints all immediate;
  set constraints all deferred;
  if (select count(*) from public.property_details where case_id = c2.id) <> 2 then raise exception 'FAIL: property details not copied'; end if;
  if (select row(a.current_value, a.growth_rate, d.property_use, d.purchase_price, d.purchase_date, d.purchase_costs, (select count(*) from public.asset_ownership where asset_id = a.id), d.annual_finance_costs)
      from public.assets a join public.property_details d on d.asset_id = a.id where a.case_id = c2.id and a.name = 'Flat 2')
     is distinct from row(250000::numeric(14,2), 0.025::numeric(9,6), 'buy_to_let'::text, 180000::numeric(14,2), '2015-03-20'::date, 6500::numeric(14,2), 2::bigint, 6000::numeric(14,2)) then
    raise exception 'FAIL: property not copied correctly';
  end if;
  if (select section24_finance_costs_bf from public.case_person_profiles where case_id = c2.id and person_id = ann) is distinct from 1500::numeric(14,2) then
    raise exception 'FAIL: section24_finance_costs_bf not copied';
  end if;
  if (select row(i.amount, i.person_id, a.name, a.case_id, r.rent_a_room, r.gross_yield)
      from public.incomes i join public.rental_details r on r.income_id = i.id join public.assets a on a.id = r.property_asset_id where i.case_id = c2.id)
     is distinct from row(1250::numeric(14,2), null::uuid, 'Flat 2'::text, c2.id, true, 0.045::numeric(6,4)) then
    raise exception 'FAIL: rent not copied to the copied property';
  end if;

  -- deleting the rent, then the property, removes its owners and details
  delete from public.incomes where id = rent.id;
  delete from public.assets where id = btl.id;
  set constraints all immediate;
  set constraints all deferred;
  if exists (select 1 from public.rental_details where income_id = rent.id) or exists (select 1 from public.asset_ownership where asset_id = btl.id)
     or exists (select 1 from public.property_details where asset_id = btl.id) then
    raise exception 'FAIL: rows left behind';
  end if;

  -- deleting a case with properties and rent removes them all
  delete from public.cases where id = c2.id;
  set constraints all immediate;
  set constraints all deferred;
  if exists (select 1 from public.rental_details where case_id = c2.id) or exists (select 1 from public.property_details where case_id = c2.id) then
    raise exception 'FAIL: a deleted case left property or rent behind';
  end if;
end;
$$;

-- User B sees nothing and can't change A's
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000e2","role":"authenticated"}', true);
do $$
begin
  if (select count(*) from public.property_details) <> 0 then raise exception 'FAIL: B sees A''s property details'; end if;
  if (select count(*) from public.rental_details) <> 0 then raise exception 'FAIL: B sees A''s rental details'; end if;
  update public.property_details set purchase_price = 1;
  delete from public.property_details;
end;
$$;

-- Signed out: no access
reset role;
set local role anon;
do $$
begin
  perform 1 from public.property_details;
  raise exception 'FAIL: anon can read property details';
exception when insufficient_privilege then null;
end;
$$;
do $$
begin
  perform 1 from public.rental_details;
  raise exception 'FAIL: anon can read rental details';
exception when insufficient_privilege then null;
end;
$$;

-- Back as A: B changed nothing
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000e1","role":"authenticated"}', true);
do $$
begin
  if (select count(*) from public.property_details where purchase_price = 1) <> 0 or (select count(*) from public.property_details) <> 2 then
    raise exception 'FAIL: B changed or deleted A''s property details';
  end if;
end;
$$;

reset role;
select 'property and rental tests: ALL PASSED' as result;

rollback;
