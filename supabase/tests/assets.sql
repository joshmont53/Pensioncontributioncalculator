-- FAT-67: assets (DC pensions so far), their ownership and details. Run against DEV only: pnpm db:test
-- One transaction, rolled back at the end. Failed assertions raise and abort.
-- The cross-table rules are deferred to commit, so each check runs `set constraints all immediate`
-- inside a sub-block to see the error now.

begin;

insert into auth.users (id, email, aud, role)
values ('00000000-0000-4000-a000-0000000000f1', 'asset-test-a@example.invalid', 'authenticated', 'authenticated'),
       ('00000000-0000-4000-a000-0000000000f2', 'asset-test-b@example.invalid', 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000f1","role":"authenticated"}', true);

insert into public.clients (id, name) values
  ('90000000-0000-4000-a000-000000000001', 'Household one'),
  ('90000000-0000-4000-a000-000000000002', 'Household two');
insert into public.people (id, client_id, first_name, is_client, date_of_birth, sex) values
  ('91000000-0000-4000-a000-000000000001', '90000000-0000-4000-a000-000000000001', 'Ann', true, '1970-06-15', 'female'),
  ('91000000-0000-4000-a000-000000000003', '90000000-0000-4000-a000-000000000001', 'Bob', true, '1968-01-01', 'male'),
  ('91000000-0000-4000-a000-000000000002', '90000000-0000-4000-a000-000000000002', 'Zed', true, '1960-01-01', 'male');

do $$
declare
  c    public.cases;
  c2   public.cases;
  ann  constant uuid := '91000000-0000-4000-a000-000000000001';
  bob  constant uuid := '91000000-0000-4000-a000-000000000003';
  zed  constant uuid := '91000000-0000-4000-a000-000000000002';
  pot  public.assets;
  pot2 public.assets;
  det  public.dc_pension_details;
begin
  -- the reference list is readable, not writable
  if not exists (select 1 from public.asset_types where code = 'dc_pension' and category = 'pension' and default_growth_key = 'economic.pensionReturn') then
    raise exception 'FAIL: dc_pension asset type missing';
  end if;
  begin
    insert into public.asset_types (code, category, label, default_growth_key) values ('x', 'other', 'X', 'economic.cpi');
    raise exception 'FAIL: asset_types writable';
  exception when insufficient_privilege then null;
  end;
  update public.asset_types set label = 'Changed' where code = 'dc_pension';
  if (select label from public.asset_types where code = 'dc_pension') <> 'Defined contribution pension' then raise exception 'FAIL: asset_types updatable'; end if;

  c := public.create_case('90000000-0000-4000-a000-000000000001', 'Model 2026', '2026-12-01', 2026::smallint);

  -- save_dc_pension writes the asset, its one owner and its details
  pot := public.save_dc_pension(null,
    jsonb_build_object('case_id', c.id, 'client_id', c.client_id, 'name', 'Acme SIPP', 'current_value', 250000, 'value_as_at', '2026-11-01',
                       'growth_rate', 0.06, 'annual_charge', 0.0075),
    ann,
    jsonb_build_object('pension_type', 'sipp', 'crystallised_value', 40000, 'tfc_rate', 0.3, 'protected_pension_age', 55));
  set constraints all immediate;
  set constraints all deferred;
  if pot.owner_id <> '00000000-0000-4000-a000-0000000000f1' or pot.category <> 'pension' or pot.asset_type <> 'dc_pension' then
    raise exception 'FAIL: asset not saved as a DC pension';
  end if;
  if (select row(person_id, share) from public.asset_ownership where asset_id = pot.id) is distinct from row(ann, 1::numeric(7,6)) then
    raise exception 'FAIL: owner not saved';
  end if;
  select * into det from public.dc_pension_details where asset_id = pot.id;
  if row(det.pension_type, det.crystallised_value, det.tfc_rate, det.protected_pension_age, det.case_id)
     is distinct from row('sipp'::text, 40000::numeric(14,2), 0.3::numeric(9,6), 55::smallint, c.id) then
    raise exception 'FAIL: details not saved';
  end if;

  -- a second, with the defaults; then replaced (every field)
  pot2 := public.save_dc_pension(null,
    jsonb_build_object('case_id', c.id, 'client_id', c.client_id, 'name', 'Workplace', 'current_value', 80000, 'value_as_at', '2026-11-01'), ann, '{}'::jsonb);
  pot2 := public.save_dc_pension(pot2.id,
    jsonb_build_object('case_id', c.id, 'client_id', c.client_id, 'name', 'Workplace', 'current_value', 82000, 'value_as_at', '2026-11-01'), ann,
    jsonb_build_object('pension_type', 'workplace'));
  set constraints all immediate;
  set constraints all deferred;
  if (select row(pension_type, crystallised_value, tfc_rate, protected_pension_age) from public.dc_pension_details where asset_id = pot2.id)
     is distinct from row('workplace'::text, 0::numeric(14,2), null::numeric(9,6), null::smallint) then
    raise exception 'FAIL: defaults or replace wrong';
  end if;
  if (select current_value from public.assets where id = pot2.id) <> 82000 then raise exception 'FAIL: value not replaced'; end if;

  -- someone from another household can't own it
  begin
    perform public.save_dc_pension(null,
      jsonb_build_object('case_id', c.id, 'client_id', c.client_id, 'name', 'X', 'current_value', 1, 'value_as_at', '2026-11-01'), zed, '{}'::jsonb);
    raise exception 'FAIL: owner from another household';
  exception when foreign_key_violation then null;
  end;

  -- the rules across the tables
  begin
    set constraints all deferred;
    update public.dc_pension_details set crystallised_value = 82000.01 where asset_id = pot2.id;
    set constraints all immediate;
    raise exception 'FAIL: crystallised more than the value';
  exception when check_violation then
    if sqlerrm not like '%dc_pension_details_crystallised%' then raise; end if;
  end;
  begin
    set constraints all deferred;
    insert into public.asset_ownership (asset_id, case_id, client_id, person_id, share) values (pot2.id, c.id, c.client_id, bob, 0.5);
    update public.asset_ownership set share = 0.5 where asset_id = pot2.id and person_id = ann;
    set constraints all immediate;
    raise exception 'FAIL: a pension with two owners';
  exception when check_violation then
    if sqlerrm not like '%asset_ownership_pension_one_owner%' then raise; end if;
  end;
  begin
    set constraints all deferred;
    update public.asset_ownership set share = 0.5 where asset_id = pot2.id;
    set constraints all immediate;
    raise exception 'FAIL: shares not totalling 1';
  exception when check_violation then
    if sqlerrm not like '%asset_ownership_total%' then raise; end if;
  end;
  begin
    set constraints all deferred;
    delete from public.dc_pension_details where asset_id = pot2.id;
    set constraints all immediate;
    raise exception 'FAIL: a pension without details';
  exception when check_violation then
    if sqlerrm not like '%dc_pension_details_required%' then raise; end if;
  end;
  begin
    set constraints all deferred;
    insert into public.assets (case_id, client_id, category, asset_type, name, current_value, value_as_at)
    values (c.id, c.client_id, 'pension', 'dc_pension', 'No owner', 1, '2026-11-01');
    set constraints all immediate;
    raise exception 'FAIL: an asset with no owner';
  exception when check_violation then
    if sqlerrm not like '%asset_ownership_total%' then raise; end if;
  end;
  begin
    insert into public.assets (case_id, client_id, category, asset_type, name, current_value, value_as_at)
    values (c.id, c.client_id, 'cash', 'dc_pension', 'Wrong category', 1, '2026-11-01');
    raise exception 'FAIL: type and category mismatch';
  exception when foreign_key_violation then null;
  end;

  -- column rules
  set constraints all deferred;
  begin update public.assets set name = ' ' where id = pot.id; raise exception 'FAIL: blank name';
  exception when check_violation then null; end;
  begin update public.assets set current_value = -1 where id = pot.id; raise exception 'FAIL: negative value';
  exception when check_violation then null; end;
  begin update public.assets set growth_rate = 0.21 where id = pot.id; raise exception 'FAIL: growth over 20 percent';
  exception when check_violation then null; end;
  begin update public.assets set annual_charge = 0.11 where id = pot.id; raise exception 'FAIL: charge over 10 percent';
  exception when check_violation then null; end;
  begin update public.dc_pension_details set pension_type = 'isa' where asset_id = pot.id; raise exception 'FAIL: unknown pension type';
  exception when check_violation then null; end;
  begin update public.dc_pension_details set tfc_rate = 0 where asset_id = pot.id; raise exception 'FAIL: tfc rate 0';
  exception when check_violation then null; end;
  begin update public.dc_pension_details set protected_pension_age = 61 where asset_id = pot.id; raise exception 'FAIL: protected age 61';
  exception when check_violation then null; end;

  -- the owner can't be deleted from under the asset
  begin
    delete from public.people where id = ann;
    raise exception 'FAIL: owner deleted';
  exception when foreign_key_violation then null;
  end;

  -- clone_case copies each asset with its owner and details, independently
  c2 := public.clone_case(c.id, 'Model 2027', '2027-11-15', 2027::smallint);
  set constraints all immediate;
  set constraints all deferred;
  if (select count(*) from public.assets where case_id = c2.id) <> 2 then raise exception 'FAIL: assets not copied by clone_case'; end if;
  if (select row(a.current_value, a.value_as_at, a.growth_rate, a.annual_charge, o.person_id, o.share, o.case_id, d.pension_type, d.crystallised_value, d.tfc_rate, d.protected_pension_age, d.case_id)
      from public.assets a join public.asset_ownership o on o.asset_id = a.id join public.dc_pension_details d on d.asset_id = a.id
      where a.case_id = c2.id and a.name = 'Acme SIPP')
     is distinct from row(250000::numeric(14,2), '2026-11-01'::date, 0.06::numeric(9,6), 0.0075::numeric(9,6), ann, 1::numeric(7,6), c2.id,
                          'sipp'::text, 40000::numeric(14,2), 0.3::numeric(9,6), 55::smallint, c2.id) then
    raise exception 'FAIL: asset not copied correctly';
  end if;
  update public.assets set current_value = 1 where case_id = c2.id;
  update public.dc_pension_details set crystallised_value = 0 where case_id = c2.id;
  set constraints all immediate;
  set constraints all deferred;
  if (select current_value from public.assets where case_id = c.id and name = 'Acme SIPP') <> 250000 then
    raise exception 'FAIL: editing the clone''s asset changed the original';
  end if;

  -- deleting an asset removes its owner and details; deleting a case removes its assets, and only its own
  delete from public.assets where id = pot2.id;
  set constraints all immediate;
  set constraints all deferred;
  if exists (select 1 from public.asset_ownership where asset_id = pot2.id) or exists (select 1 from public.dc_pension_details where asset_id = pot2.id) then
    raise exception 'FAIL: owner or details left behind';
  end if;
  delete from public.cases where id = c2.id;
  set constraints all immediate;
  set constraints all deferred;
  if exists (select 1 from public.assets where case_id = c2.id) or exists (select 1 from public.asset_ownership where case_id = c2.id) then
    raise exception 'FAIL: assets left behind';
  end if;
  if (select count(*) from public.assets where case_id = c.id) <> 1 then raise exception 'FAIL: the other case''s assets were deleted'; end if;
end;
$$;

-- User B sees nothing and can't change A's
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000f2","role":"authenticated"}', true);
do $$
begin
  if (select count(*) from public.assets) + (select count(*) from public.asset_ownership) + (select count(*) from public.dc_pension_details) <> 0 then
    raise exception 'FAIL: B sees A''s assets';
  end if;
  if (select count(*) from public.asset_types) = 0 then raise exception 'FAIL: B can''t read asset types'; end if;
  update public.assets set current_value = 1;
  delete from public.dc_pension_details;
  delete from public.asset_ownership;
  delete from public.assets;
end;
$$;

-- Signed out: no access
reset role;
set local role anon;
do $$
begin
  perform 1 from public.assets;
  raise exception 'FAIL: anon can read assets';
exception when insufficient_privilege then null;
end;
$$;
do $$
begin
  perform 1 from public.asset_types;
  raise exception 'FAIL: anon can read asset types';
exception when insufficient_privilege then null;
end;
$$;

-- Back as A: B changed nothing
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000f1","role":"authenticated"}', true);
do $$
begin
  if (select count(*) from public.assets where current_value = 250000) <> 1 or (select count(*) from public.dc_pension_details) <> 1 then
    raise exception 'FAIL: B changed or deleted A''s assets';
  end if;
end;
$$;

reset role;
select 'assets tests: ALL PASSED' as result;

rollback;
