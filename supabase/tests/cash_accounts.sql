-- FAT-73: cash accounts (assets in category cash, with cash_details). Run against DEV only: pnpm db:test
-- One transaction, rolled back at the end. Failed assertions raise and abort.
-- The cross-table rules are deferred to commit, so each check runs `set constraints all immediate`
-- inside a sub-block to see the error now.

begin;

insert into auth.users (id, email, aud, role)
values ('00000000-0000-4000-a000-0000000000c1', 'cash-test-a@example.invalid', 'authenticated', 'authenticated'),
       ('00000000-0000-4000-a000-0000000000c2', 'cash-test-b@example.invalid', 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000c1","role":"authenticated"}', true);

insert into public.clients (id, name) values
  ('92000000-0000-4000-a000-000000000001', 'Household one'),
  ('92000000-0000-4000-a000-000000000002', 'Household two');
insert into public.people (id, client_id, first_name, is_client, date_of_birth, sex) values
  ('93000000-0000-4000-a000-000000000001', '92000000-0000-4000-a000-000000000001', 'Ann', true, '1970-06-15', 'female'),
  ('93000000-0000-4000-a000-000000000003', '92000000-0000-4000-a000-000000000001', 'Bob', true, '1968-01-01', 'male'),
  ('93000000-0000-4000-a000-000000000002', '92000000-0000-4000-a000-000000000002', 'Zed', true, '1960-01-01', 'male');

do $$
declare
  c     public.cases;
  c2    public.cases;
  ann   constant uuid := '93000000-0000-4000-a000-000000000001';
  bob   constant uuid := '93000000-0000-4000-a000-000000000003';
  zed   constant uuid := '93000000-0000-4000-a000-000000000002';
  joint public.assets;
  isa   public.assets;
  det   public.cash_details;
  asset jsonb;
begin
  if not exists (select 1 from public.asset_types where code = 'cash_account' and category = 'cash' and default_growth_key = 'economic.cashReturn') then
    raise exception 'FAIL: cash_account asset type missing';
  end if;

  c := public.create_case('92000000-0000-4000-a000-000000000001', 'Model 2026', '2026-12-01', 2026::smallint);
  asset := jsonb_build_object('case_id', c.id, 'client_id', c.client_id, 'value_as_at', '2026-11-01');

  -- save_cash_account writes the asset, its owners and its details: a joint account 60/40
  joint := public.save_cash_account(null, asset || jsonb_build_object('name', 'Joint saver', 'current_value', 40000),
    jsonb_build_array(jsonb_build_object('person_id', ann, 'share', 0.6), jsonb_build_object('person_id', bob, 'share', 0.4)),
    jsonb_build_object('account_type', 'notice', 'interest_rate', 0.045));
  set constraints all immediate;
  set constraints all deferred;
  if joint.category <> 'cash' or joint.asset_type <> 'cash_account' or joint.growth_rate is not null or joint.annual_charge is not null then
    raise exception 'FAIL: not saved as a cash account';
  end if;
  if (select array_agg(row(person_id, share)::text order by share desc) from public.asset_ownership where asset_id = joint.id)
     is distinct from array[row(ann, 0.6::numeric(7,6))::text, row(bob, 0.4::numeric(7,6))::text] then
    raise exception 'FAIL: owners not saved';
  end if;
  select * into det from public.cash_details where asset_id = joint.id;
  if row(det.account_type, det.interest_rate, det.is_cash_isa, det.case_id) is distinct from row('notice'::text, 0.045::numeric(9,6), false, c.id) then
    raise exception 'FAIL: details not saved';
  end if;

  -- a cash ISA with the defaults (easy access, the cash interest setting); then replaced
  isa := public.save_cash_account(null, asset || jsonb_build_object('name', 'Cash ISA', 'current_value', 15000),
    jsonb_build_array(jsonb_build_object('person_id', ann, 'share', 1)), jsonb_build_object('is_cash_isa', true));
  set constraints all immediate;
  set constraints all deferred;
  if (select row(account_type, interest_rate, is_cash_isa) from public.cash_details where asset_id = isa.id)
     is distinct from row('easy_access'::text, null::numeric(9,6), true) then
    raise exception 'FAIL: defaults wrong';
  end if;
  isa := public.save_cash_account(isa.id, asset || jsonb_build_object('name', 'Cash ISA', 'current_value', 16000),
    jsonb_build_array(jsonb_build_object('person_id', bob, 'share', 1)), jsonb_build_object('is_cash_isa', true, 'account_type', 'fixed_term', 'interest_rate', 0.04));
  set constraints all immediate;
  set constraints all deferred;
  if (select row(a.current_value, o.person_id, d.account_type, d.interest_rate)
      from public.assets a join public.asset_ownership o on o.asset_id = a.id join public.cash_details d on d.asset_id = a.id where a.id = isa.id)
     is distinct from row(16000::numeric(14,2), bob, 'fixed_term'::text, 0.04::numeric(9,6)) then
    raise exception 'FAIL: replace wrong';
  end if;

  -- a pension id can't be saved as a cash account
  begin
    set constraints all deferred;
    perform public.save_cash_account('00000000-0000-4000-a000-00000000dead', asset || jsonb_build_object('name', 'X', 'current_value', 1),
      jsonb_build_array(jsonb_build_object('person_id', ann, 'share', 1)), '{}'::jsonb);
    raise exception 'FAIL: unknown id saved';
  exception when no_data_found then null;
  end;

  -- someone from another household can't own it
  begin
    set constraints all deferred;
    perform public.save_cash_account(null, asset || jsonb_build_object('name', 'X', 'current_value', 1),
      jsonb_build_array(jsonb_build_object('person_id', zed, 'share', 1)), '{}'::jsonb);
    raise exception 'FAIL: owner from another household';
  exception when foreign_key_violation then null;
  end;

  -- the rules across the tables
  begin
    set constraints all deferred;
    perform public.save_cash_account(null, asset || jsonb_build_object('name', 'X', 'current_value', 1), '[]'::jsonb, '{}'::jsonb);
    raise exception 'FAIL: no owners';
  exception when check_violation then
    if sqlerrm not like '%asset_ownership_total%' then raise; end if;
  end;
  begin
    set constraints all deferred;
    perform public.save_cash_account(null, asset || jsonb_build_object('name', 'X', 'current_value', 1),
      jsonb_build_array(jsonb_build_object('person_id', ann, 'share', 0.5), jsonb_build_object('person_id', bob, 'share', 0.4)), '{}'::jsonb);
    set constraints all immediate;
    raise exception 'FAIL: shares not totalling 1';
  exception when check_violation then
    if sqlerrm not like '%asset_ownership_total%' then raise; end if;
  end;
  begin
    set constraints all deferred;
    perform public.save_cash_account(null, asset || jsonb_build_object('name', 'X', 'current_value', 1),
      jsonb_build_array(jsonb_build_object('person_id', ann, 'share', 0.5), jsonb_build_object('person_id', bob, 'share', 0.5)), jsonb_build_object('is_cash_isa', true));
    set constraints all immediate;
    raise exception 'FAIL: a joint cash ISA';
  exception when check_violation then
    if sqlerrm not like '%asset_ownership_isa_one_owner%' then raise; end if;
  end;
  begin
    set constraints all deferred;
    update public.assets set growth_rate = 0.03 where id = joint.id;
    set constraints all immediate;
    raise exception 'FAIL: a growth rate on a cash account';
  exception when check_violation then
    if sqlerrm not like '%cash_details_interest%' then raise; end if;
  end;
  begin
    set constraints all deferred;
    delete from public.cash_details where asset_id = joint.id;
    set constraints all immediate;
    raise exception 'FAIL: a cash account without details';
  exception when check_violation then
    if sqlerrm not like '%cash_details_required%' then raise; end if;
  end;

  -- column rules
  set constraints all deferred;
  begin update public.cash_details set account_type = 'isa' where asset_id = joint.id; raise exception 'FAIL: unknown account type';
  exception when check_violation then null; end;
  begin update public.cash_details set interest_rate = -0.001 where asset_id = joint.id; raise exception 'FAIL: negative interest';
  exception when check_violation then null; end;
  begin update public.cash_details set interest_rate = 0.201 where asset_id = joint.id; raise exception 'FAIL: interest over 20 percent';
  exception when check_violation then null; end;
  begin
    insert into public.cash_details (asset_id, case_id, category) values (joint.id, c.id, 'pension');
    raise exception 'FAIL: details for another category';
  exception when check_violation then null; end;

  -- clone_case copies each account with its owners and details, independently
  c2 := public.clone_case(c.id, 'Model 2027', '2027-11-15', 2027::smallint);
  set constraints all immediate;
  set constraints all deferred;
  if (select count(*) from public.cash_details where case_id = c2.id) <> 2 then raise exception 'FAIL: cash details not copied by clone_case'; end if;
  if (select row(a.current_value, d.account_type, d.interest_rate, d.is_cash_isa, d.case_id, (select sum(share) from public.asset_ownership where asset_id = a.id), (select count(*) from public.asset_ownership where asset_id = a.id))
      from public.assets a join public.cash_details d on d.asset_id = a.id where a.case_id = c2.id and a.name = 'Joint saver')
     is distinct from row(40000::numeric(14,2), 'notice'::text, 0.045::numeric(9,6), false, c2.id, 1::numeric, 2::bigint) then
    raise exception 'FAIL: cash account not copied correctly';
  end if;
  update public.cash_details set interest_rate = 0.01 where case_id = c2.id;
  if (select interest_rate from public.cash_details where asset_id = joint.id) <> 0.045 then
    raise exception 'FAIL: editing the clone''s account changed the original';
  end if;

  -- deleting an account removes its owners and details
  delete from public.assets where id = joint.id;
  set constraints all immediate;
  set constraints all deferred;
  if exists (select 1 from public.asset_ownership where asset_id = joint.id) or exists (select 1 from public.cash_details where asset_id = joint.id) then
    raise exception 'FAIL: owners or details left behind';
  end if;
end;
$$;

-- User B sees nothing and can't change A's
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000c2","role":"authenticated"}', true);
do $$
begin
  if (select count(*) from public.cash_details) <> 0 then raise exception 'FAIL: B sees A''s cash details'; end if;
  update public.cash_details set interest_rate = 0.1;
  delete from public.cash_details;
end;
$$;

-- Signed out: no access
reset role;
set local role anon;
do $$
begin
  perform 1 from public.cash_details;
  raise exception 'FAIL: anon can read cash details';
exception when insufficient_privilege then null;
end;
$$;

-- Back as A: B changed nothing
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000c1","role":"authenticated"}', true);
do $$
begin
  if (select count(*) from public.cash_details where interest_rate = 0.1) <> 0 or (select count(*) from public.cash_details) <> 3 then
    raise exception 'FAIL: B changed or deleted A''s cash details';
  end if;
end;
$$;

reset role;
select 'cash accounts tests: ALL PASSED' as result;

rollback;
