-- FAT-172: plans a scenario creates (FAT-168, transfers). A plan (pension, cash account, ISA, GIA or bond) can
-- belong to one scenario: it starts at nil (its money comes from transfers), only that scenario sees it, and it goes
-- when the scenario is deleted.
--
--   assets.scenario_id   the scenario that created the plan; null for the case's own plans. Fixed once set.
--   check_asset_rules    a scenario plan's kind, and that it starts at nil (no crystallised value, base cost or
--                        premiums); a scenario bond needs no premium. Otherwise unchanged from 20261215000000_venture_capital.sql.
--   save_dc_pension, save_cash_account, save_investment, save_bond
--                        write scenario_id. Otherwise unchanged from 20261207010000_assets.sql,
--                        20261207060000_cash_accounts.sql, 20261212000100_save_investment_not_bonds.sql and
--                        20261212000000_investment_bonds.sql.
--   duplicate_scenario   copies the scenario's own plans, the contributions into them, and points the copied events at
--                        the copies. Otherwise unchanged from 20261212000000_investment_bonds.sql.
--   clone_case           keeps a scenario's plans with its copy (and drops those of scenarios not copied, with their
--                        contributions). Otherwise unchanged from 20261215000000_venture_capital.sql.

alter table public.assets add column scenario_id uuid;
alter table public.assets add constraint assets_scenario_fk
  foreign key (scenario_id, case_id) references public.scenarios (id, case_id) on delete cascade;
alter table public.assets add constraint assets_scenario_plan_nil check (scenario_id is null or current_value = 0);
create index assets_scenario_idx on public.assets (scenario_id) where scenario_id is not null;
comment on column public.assets.scenario_id is 'The scenario that created this plan (FAT-172), which only that scenario sees; null for the case''s own plans. Starts at nil; fixed once set.';

create or replace function public.assets_scenario_fixed()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.scenario_id is distinct from old.scenario_id then
    raise exception using errcode = 'check_violation',
      message = 'new row violates constraint "assets_scenario_fixed": a plan''s scenario can''t change';
  end if;
  return new;
end;
$$;
revoke execute on function public.assets_scenario_fixed() from public, anon, authenticated;
create trigger assets_scenario_fixed before update of scenario_id on public.assets
  for each row execute function public.assets_scenario_fixed();

create or replace function public.check_asset_rules()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  aid     uuid;
  a       public.assets;
  owners  integer;
  total   numeric;
  det     public.dc_pension_details;
  cash    public.cash_details;
  prop    public.property_details;
  bond    public.bond_details;
  inv     public.investment_details;
begin
  -- separate branches: a CASE expression reads both record fields, and an assets row has no asset_id
  if tg_table_name = 'assets' then
    aid := coalesce(new.id, old.id);
  else
    aid := coalesce(new.asset_id, old.asset_id);
  end if;
  select * into a from public.assets where id = aid;
  -- the asset itself was deleted (or cascaded): nothing to check
  if not found then
    return null;
  end if;

  -- a plan a scenario creates (FAT-172): a pension, cash account, ISA, GIA or bond, at nil (its money comes from transfers)
  if a.scenario_id is not null then
    if a.category not in ('pension', 'cash', 'investment') or a.asset_type in ('vct', 'eis', 'seis') then
      raise exception using errcode = 'check_violation',
        message = 'new row violates constraint "assets_scenario_plan_kind": a scenario can only create a pension, cash account, ISA, GIA or bond';
    end if;
    if exists (select 1 from public.dc_pension_details where asset_id = aid and crystallised_value <> 0)
       or exists (select 1 from public.investment_details where asset_id = aid and coalesce(base_cost, 0) <> 0)
       or exists (select 1 from public.bond_premiums where asset_id = aid) then
      raise exception using errcode = 'check_violation',
        message = 'new row violates constraint "assets_scenario_plan_nil": a plan a scenario creates starts at nil';
    end if;
  end if;

  select count(*), coalesce(sum(share), 0) into owners, total from public.asset_ownership where asset_id = aid;
  if total <> 1 then
    raise exception using errcode = 'check_violation',
      message = 'new row violates constraint "asset_ownership_total": an asset''s ownership shares must add up to 100 percent';
  end if;

  if a.category = 'pension' then
    if owners <> 1 then
      raise exception using errcode = 'check_violation',
        message = 'new row violates constraint "asset_ownership_pension_one_owner": a pension has exactly one owner';
    end if;
    select * into det from public.dc_pension_details where asset_id = aid;
    if not found then
      raise exception using errcode = 'check_violation',
        message = 'new row violates constraint "dc_pension_details_required": a pension needs its details';
    end if;
    if det.crystallised_value > a.current_value then
      raise exception using errcode = 'check_violation',
        message = 'new row violates constraint "dc_pension_details_crystallised": the crystallised amount is more than the value';
    end if;
  elsif a.category = 'cash' then
    select * into cash from public.cash_details where asset_id = aid;
    if not found then
      raise exception using errcode = 'check_violation',
        message = 'new row violates constraint "cash_details_required": a cash account needs its details';
    end if;
    if a.growth_rate is not null or a.annual_charge is not null then
      raise exception using errcode = 'check_violation',
        message = 'new row violates constraint "cash_details_interest": a cash account''s interest rate is in its details, with no growth rate or charge';
    end if;
    if cash.is_cash_isa and owners <> 1 then
      raise exception using errcode = 'check_violation',
        message = 'new row violates constraint "asset_ownership_isa_one_owner": a cash ISA has exactly one owner';
    end if;
  elsif a.category = 'property' then
    select * into prop from public.property_details where asset_id = aid;
    if not found then
      raise exception using errcode = 'check_violation',
        message = 'new row violates constraint "property_details_required": a property needs its details';
    end if;
    if a.annual_charge is not null then
      raise exception using errcode = 'check_violation',
        message = 'new row violates constraint "property_details_no_charge": a property has no annual charge';
    end if;
    if prop.purchase_date is not null and prop.purchase_date > a.value_as_at then
      raise exception using errcode = 'check_violation',
        message = 'new row violates constraint "property_details_purchase_date": the purchase date can''t be after the valuation date';
    end if;
    if prop.joint_tenancy and (owners < 2 or (select max(x.share) - min(x.share) from public.asset_ownership x where x.asset_id = aid) > 0) then
      raise exception using errcode = 'check_violation',
        message = 'new row violates constraint "property_details_joint_tenancy": joint tenants own a property in equal shares, so it needs two or more owners with the same share';
    end if;
  elsif a.category = 'investment' then
    if a.asset_type in ('onshore_bond', 'offshore_bond') then
      select * into bond from public.bond_details where asset_id = aid;
      if not found then
        raise exception using errcode = 'check_violation',
          message = 'new row violates constraint "bond_details_required": a bond needs its details';
      end if;
      if bond.wrapper <> a.asset_type then
        raise exception using errcode = 'check_violation',
          message = 'new row violates constraint "bond_details_wrapper": a bond''s details must match its type';
      end if;
      if exists (select 1 from public.investment_details where asset_id = aid) then
        raise exception using errcode = 'check_violation',
          message = 'new row violates constraint "bond_details_only": a bond has bond details, not investment details';
      end if;
      if a.scenario_id is null and not exists (select 1 from public.bond_premiums where asset_id = aid) then
        raise exception using errcode = 'check_violation',
          message = 'new row violates constraint "bond_premiums_required": a bond needs at least one premium';
      end if;
      if exists (select 1 from public.bond_premiums where asset_id = aid and premium_date > a.value_as_at) then
        raise exception using errcode = 'check_violation',
          message = 'new row violates constraint "bond_premiums_date": a premium can''t be after the valuation date';
      end if;
    else
      select * into inv from public.investment_details where asset_id = aid;
      if not found then
        raise exception using errcode = 'check_violation',
          message = 'new row violates constraint "investment_details_required": an investment needs its details';
      end if;
      if inv.wrapper <> a.asset_type then
        raise exception using errcode = 'check_violation',
          message = 'new row violates constraint "investment_details_wrapper": an investment''s details must match its type';
      end if;
      if inv.wrapper in ('isa', 'lisa') and owners <> 1 then
        raise exception using errcode = 'check_violation',
          message = 'new row violates constraint "asset_ownership_isa_one_owner": an ISA has exactly one owner';
      end if;
      -- VCT, EIS and SEIS (FAT-98): relief belongs to the subscriber, so one owner; subscriptions on or before the valuation date
      if inv.wrapper in ('vct', 'eis', 'seis') and owners <> 1 then
        raise exception using errcode = 'check_violation',
          message = 'new row violates constraint "asset_ownership_venture_one_owner": a VCT, EIS or SEIS holding has exactly one owner';
      end if;
      if inv.wrapper in ('vct', 'eis', 'seis') and exists (select 1 from public.subscription_lots where asset_id = aid and subscription_date > a.value_as_at) then
        raise exception using errcode = 'check_violation',
          message = 'new row violates constraint "subscription_lots_date": a subscription can''t be after the valuation date';
      end if;
      if inv.wrapper not in ('vct', 'eis', 'seis') and exists (select 1 from public.subscription_lots where asset_id = aid) then
        raise exception using errcode = 'check_violation',
          message = 'new row violates constraint "subscription_lots_asset_kind": only a VCT, EIS or SEIS holding has subscriptions';
      end if;
      if exists (select 1 from public.bond_details where asset_id = aid) then
        raise exception using errcode = 'check_violation',
          message = 'new row violates constraint "bond_details_only": only a bond has bond details';
      end if;
    end if;
  end if;
  return null;
end;
$$;

revoke execute on function public.check_asset_rules() from public, anon, authenticated;

create or replace function public.save_dc_pension(p_id uuid, p_asset jsonb, p_person_id uuid, p_details jsonb)
returns public.assets
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v    public.assets;
  d    public.dc_pension_details;
  saved public.assets;
begin
  v := jsonb_populate_record(null::public.assets, p_asset);
  d := jsonb_populate_record(null::public.dc_pension_details, p_details);

  if p_id is null then
    insert into public.assets (case_id, client_id, category, asset_type, name, current_value, value_as_at, growth_rate, annual_charge, notes, scenario_id)
    values (v.case_id, v.client_id, 'pension', 'dc_pension', v.name, v.current_value, v.value_as_at, v.growth_rate, v.annual_charge, v.notes, v.scenario_id)
    returning * into saved;
  else
    update public.assets set
      name = v.name, current_value = v.current_value, value_as_at = v.value_as_at, growth_rate = v.growth_rate,
      annual_charge = v.annual_charge, notes = v.notes, scenario_id = v.scenario_id
    where id = p_id and category = 'pension'
    returning * into saved;
    if not found then
      raise exception using errcode = 'no_data_found', message = 'Pension not found.';
    end if;
    delete from public.asset_ownership where asset_id = saved.id;
    delete from public.dc_pension_details where asset_id = saved.id;
  end if;

  insert into public.asset_ownership (asset_id, case_id, client_id, person_id, share)
  values (saved.id, saved.case_id, saved.client_id, p_person_id, 1);

  insert into public.dc_pension_details (asset_id, case_id, pension_type, crystallised_value, tfc_rate, protected_pension_age)
  values (saved.id, saved.case_id, coalesce(d.pension_type, 'personal'), coalesce(d.crystallised_value, 0), d.tfc_rate, d.protected_pension_age);

  return saved;
end;
$$;

create or replace function public.save_cash_account(p_id uuid, p_asset jsonb, p_owners jsonb, p_details jsonb)
returns public.assets
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v     public.assets;
  d     public.cash_details;
  saved public.assets;
begin
  v := jsonb_populate_record(null::public.assets, p_asset);
  d := jsonb_populate_record(null::public.cash_details, p_details);
  if p_owners is null or jsonb_typeof(p_owners) <> 'array' or jsonb_array_length(p_owners) = 0 then
    raise exception using errcode = 'check_violation',
      message = 'new row violates constraint "asset_ownership_total": an asset''s ownership shares must add up to 100 percent';
  end if;

  if p_id is null then
    insert into public.assets (case_id, client_id, category, asset_type, name, current_value, value_as_at, notes, scenario_id)
    values (v.case_id, v.client_id, 'cash', 'cash_account', v.name, v.current_value, v.value_as_at, v.notes, v.scenario_id)
    returning * into saved;
  else
    update public.assets set
      name = v.name, current_value = v.current_value, value_as_at = v.value_as_at, notes = v.notes, scenario_id = v.scenario_id
    where id = p_id and category = 'cash'
    returning * into saved;
    if not found then
      raise exception using errcode = 'no_data_found', message = 'Cash account not found.';
    end if;
    delete from public.asset_ownership where asset_id = saved.id;
    delete from public.cash_details where asset_id = saved.id;
  end if;

  insert into public.asset_ownership (asset_id, case_id, client_id, person_id, share)
  select saved.id, saved.case_id, saved.client_id, (o->>'person_id')::uuid, (o->>'share')::numeric
  from jsonb_array_elements(p_owners) o;

  insert into public.cash_details (asset_id, case_id, account_type, interest_rate, is_cash_isa)
  values (saved.id, saved.case_id, coalesce(d.account_type, 'easy_access'), d.interest_rate, coalesce(d.is_cash_isa, false));

  return saved;
end;
$$;

create or replace function public.save_investment(p_id uuid, p_asset jsonb, p_owners jsonb, p_details jsonb)
returns public.assets
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v     public.assets;
  d     public.investment_details;
  saved public.assets;
begin
  v := jsonb_populate_record(null::public.assets, p_asset);
  d := jsonb_populate_record(null::public.investment_details, p_details);
  if p_owners is null or jsonb_typeof(p_owners) <> 'array' or jsonb_array_length(p_owners) = 0 then
    raise exception using errcode = 'check_violation',
      message = 'new row violates constraint "asset_ownership_total": an asset''s ownership shares must add up to 100 percent';
  end if;

  if p_id is null then
    insert into public.assets (case_id, client_id, category, asset_type, name, current_value, value_as_at, growth_rate, annual_charge, notes, scenario_id)
    values (v.case_id, v.client_id, 'investment', coalesce(d.wrapper, 'gia'), v.name, v.current_value, v.value_as_at, v.growth_rate, v.annual_charge, v.notes, v.scenario_id)
    returning * into saved;
  else
    update public.assets set
      name = v.name, current_value = v.current_value, value_as_at = v.value_as_at, growth_rate = v.growth_rate,
      annual_charge = v.annual_charge, notes = v.notes, scenario_id = v.scenario_id
    where id = p_id and category = 'investment' and asset_type not in ('onshore_bond', 'offshore_bond')
    returning * into saved;
    if not found then
      raise exception using errcode = 'no_data_found', message = 'Investment not found.';
    end if;
    delete from public.asset_ownership where asset_id = saved.id;
    -- the details are updated in place: deleting them would delete the investment's sales
    update public.investment_details set
      base_cost = d.base_cost, yield_rate = coalesce(d.yield_rate, 0), income_treatment = coalesce(d.income_treatment, 'reinvest')
    where asset_id = saved.id;
  end if;

  insert into public.asset_ownership (asset_id, case_id, client_id, person_id, share)
  select saved.id, saved.case_id, saved.client_id, (o->>'person_id')::uuid, (o->>'share')::numeric
  from jsonb_array_elements(p_owners) o;

  if p_id is null then
    insert into public.investment_details (asset_id, case_id, wrapper, base_cost, yield_rate, income_treatment)
    values (saved.id, saved.case_id, coalesce(d.wrapper, 'gia'), d.base_cost, coalesce(d.yield_rate, 0), coalesce(d.income_treatment, 'reinvest'));
  end if;

  return saved;
end;
$$;

create or replace function public.save_bond(p_id uuid, p_asset jsonb, p_owners jsonb, p_details jsonb, p_premiums jsonb)
returns public.assets
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v     public.assets;
  d     public.bond_details;
  saved public.assets;
begin
  v := jsonb_populate_record(null::public.assets, p_asset);
  d := jsonb_populate_record(null::public.bond_details, p_details);
  if p_owners is null or jsonb_typeof(p_owners) <> 'array' or jsonb_array_length(p_owners) = 0 then
    raise exception using errcode = 'check_violation',
      message = 'new row violates constraint "asset_ownership_total": an asset''s ownership shares must add up to 100 percent';
  end if;
  -- a bond a scenario creates has no premiums: its money comes from a transfer (FAT-172)
  if v.scenario_id is null and (p_premiums is null or jsonb_typeof(p_premiums) <> 'array' or jsonb_array_length(p_premiums) = 0) then
    raise exception using errcode = 'check_violation',
      message = 'new row violates constraint "bond_premiums_required": a bond needs at least one premium';
  end if;

  if p_id is null then
    insert into public.assets (case_id, client_id, category, asset_type, name, current_value, value_as_at, growth_rate, annual_charge, notes, scenario_id)
    values (v.case_id, v.client_id, 'investment', d.wrapper, v.name, v.current_value, v.value_as_at, v.growth_rate, v.annual_charge, v.notes, v.scenario_id)
    returning * into saved;
  else
    -- the wrapper can change: the asset type follows it (the details are checked against it at commit)
    update public.assets set
      asset_type = d.wrapper, name = v.name, current_value = v.current_value, value_as_at = v.value_as_at, growth_rate = v.growth_rate,
      annual_charge = v.annual_charge, notes = v.notes, scenario_id = v.scenario_id
    where id = p_id and category = 'investment' and asset_type in ('onshore_bond', 'offshore_bond')
    returning * into saved;
    if not found then
      raise exception using errcode = 'no_data_found', message = 'Bond not found.';
    end if;
    delete from public.asset_ownership where asset_id = saved.id;
    -- updated in place, so the withdrawals that name the bond stay
    update public.bond_details set
      wrapper = d.wrapper, withdrawals_to_date = coalesce(d.withdrawals_to_date, 0), gains_taxed = coalesce(d.gains_taxed, 0),
      allowance_available = d.allowance_available
    where asset_id = saved.id;
    delete from public.bond_premiums where asset_id = saved.id;
  end if;

  insert into public.asset_ownership (asset_id, case_id, client_id, person_id, share)
  select saved.id, saved.case_id, saved.client_id, (o->>'person_id')::uuid, (o->>'share')::numeric
  from jsonb_array_elements(p_owners) o;

  if p_id is null then
    insert into public.bond_details (asset_id, case_id, wrapper, withdrawals_to_date, gains_taxed, allowance_available)
    values (saved.id, saved.case_id, d.wrapper, coalesce(d.withdrawals_to_date, 0), coalesce(d.gains_taxed, 0), d.allowance_available);
  end if;

  insert into public.bond_premiums (asset_id, case_id, premium_date, amount, segments)
  select saved.id, saved.case_id, (p->>'premium_date')::date, (p->>'amount')::numeric, coalesce((p->>'segments')::integer, 1)
  from jsonb_array_elements(p_premiums) p;

  return saved;
end;
$$;

create or replace function public.duplicate_scenario(p_source_scenario_id uuid, p_name text)
returns public.scenarios
language plpgsql
security invoker
set search_path = ''
as $$
declare
  src          public.scenarios;
  new_scenario public.scenarios;
  src_asset    public.assets;
  new_id       uuid;
  -- old id -> new id, for the scenario's own plans (FAT-172)
  asset_map    jsonb := '{}';
begin
  select * into src from public.scenarios where id = p_source_scenario_id;
  if not found then
    raise exception using errcode = 'no_data_found', message = 'Scenario not found.';
  end if;

  insert into public.scenarios (case_id, name, is_base, description, sort_order, cloned_from_scenario_id)
  values (
    src.case_id, p_name, false, src.description,
    (select coalesce(max(sort_order), 0) + 1 from public.scenarios where case_id = src.case_id),
    src.id
  )
  returning * into new_scenario;

  -- Assumption overrides, values and uprating rules (FAT-49, FAT-145)
  insert into public.assumption_overrides (scope, case_id, scenario_id, key, from_tax_year, to_tax_year, value, note, uprate_by)
  select 'scenario', o.case_id, new_scenario.id, o.key, o.from_tax_year, o.to_tax_year, o.value, o.note, o.uprate_by
  from public.assumption_overrides o
  where o.scenario_id = src.id;

  -- Its own plans (FAT-172), with their owners and details
  for src_asset in select * from public.assets where scenario_id = src.id order by created_at, id loop
    insert into public.assets (case_id, client_id, category, asset_type, name, current_value, value_as_at, growth_rate, annual_charge, notes, scenario_id)
    values (src_asset.case_id, src_asset.client_id, src_asset.category, src_asset.asset_type, src_asset.name, src_asset.current_value,
            src_asset.value_as_at, src_asset.growth_rate, src_asset.annual_charge, src_asset.notes, new_scenario.id)
    returning id into new_id;
    asset_map := asset_map || jsonb_build_object(src_asset.id::text, new_id);

    insert into public.asset_ownership (asset_id, case_id, client_id, person_id, share)
    select new_id, ao.case_id, ao.client_id, ao.person_id, ao.share from public.asset_ownership ao where ao.asset_id = src_asset.id;
    insert into public.dc_pension_details (asset_id, case_id, pension_type, crystallised_value, tfc_rate, protected_pension_age)
    select new_id, dd.case_id, dd.pension_type, dd.crystallised_value, dd.tfc_rate, dd.protected_pension_age from public.dc_pension_details dd where dd.asset_id = src_asset.id;
    insert into public.cash_details (asset_id, case_id, account_type, interest_rate, is_cash_isa)
    select new_id, cd.case_id, cd.account_type, cd.interest_rate, cd.is_cash_isa from public.cash_details cd where cd.asset_id = src_asset.id;
    insert into public.investment_details (asset_id, case_id, wrapper, base_cost, yield_rate, income_treatment)
    select new_id, idt.case_id, idt.wrapper, idt.base_cost, idt.yield_rate, idt.income_treatment from public.investment_details idt where idt.asset_id = src_asset.id;
    insert into public.bond_details (asset_id, case_id, wrapper, withdrawals_to_date, gains_taxed, allowance_available)
    select new_id, bd.case_id, bd.wrapper, bd.withdrawals_to_date, bd.gains_taxed, bd.allowance_available from public.bond_details bd where bd.asset_id = src_asset.id;

    -- contributions into it, onto the copy
    insert into public.contributions (case_id, client_id, person_id, asset_id, charity_name, employment_income_id, method,
                                      employee_basis, employee_value, employee_amount_is_net, employer_basis, employer_value,
                                      frequency, start_tax_year, end_tax_year, escalation_type, escalation_rate)
    select c.case_id, c.client_id, c.person_id, new_id, c.charity_name, c.employment_income_id, c.method,
           c.employee_basis, c.employee_value, c.employee_amount_is_net, c.employer_basis, c.employer_value,
           c.frequency, c.start_tax_year, c.end_tax_year, c.escalation_type, c.escalation_rate
    from public.contributions c where c.asset_id = src_asset.id
    order by c.created_at, c.id;
  end loop;

  -- Its decisions (FAT-159), DC withdrawal plans (FAT-68), investment sales (FAT-89), property sales (FAT-90) and bond withdrawals (FAT-93): the same records, same case
  insert into public.scenario_events (case_id, scenario_id, event_type, person_id, state_pension_id, db_pension_id, dc_pension_id, investment_id, property_id, bond_id, trigger_kind, trigger_value, params, sort_order)
  select e.case_id, new_scenario.id, e.event_type, e.person_id, e.state_pension_id, e.db_pension_id,
         coalesce((asset_map->>e.dc_pension_id::text)::uuid, e.dc_pension_id),
         coalesce((asset_map->>e.investment_id::text)::uuid, e.investment_id),
         e.property_id,
         coalesce((asset_map->>e.bond_id::text)::uuid, e.bond_id),
         e.trigger_kind, e.trigger_value, e.params, e.sort_order
  from public.scenario_events e
  where e.scenario_id = src.id;

  return new_scenario;
end;
$$;

create or replace function public.clone_case(
  p_source_case_id  uuid,
  p_name            text,
  p_valuation_date  date,
  p_start_tax_year  smallint
)
returns public.cases
language plpgsql
security invoker
set search_path = ''
as $$
declare
  src      public.cases;
  new_case public.cases;
  i        public.incomes;
  scheme   public.db_pensions;
  src_asset public.assets;
  new_id   uuid;
  -- old id -> new id, for rental_details (an income and its property, FAT-78)
  income_map jsonb := '{}';
  asset_map  jsonb := '{}';
  new_scenario_id uuid;
begin
  select * into src from public.cases where id = p_source_case_id;
  if not found then
    raise exception using errcode = 'no_data_found', message = 'Case not found.';
  end if;

  -- 1. The case. Always starts as a draft, whatever the source's status.
  insert into public.cases (client_id, name, valuation_date, start_tax_year, status, cloned_from_case_id, notes)
  values (src.client_id, p_name, p_valuation_date, p_start_tax_year, 'draft', src.id, src.notes)
  returning * into new_case;

  -- 2. Scenarios: the current ones, plus the base scenario in any case, so the
  -- copy always has exactly one base.
  insert into public.scenarios (case_id, name, is_base, description, sort_order, cloned_from_scenario_id)
  select new_case.id, s.name, s.is_base, s.description, s.sort_order, s.id
  from public.scenarios s
  where s.case_id = src.id
    and (s.archived_at is null or s.is_base);

  -- 3. Per-person facts (FAT-48; lump sum allowances, FAT-69; MPAA trigger, FAT-70; small pots, FAT-160; capital losses, FAT-91).
  insert into public.case_person_profiles (case_id, client_id, person_id, age_at_death,
                                            lsa_used, lsdba_used, pension_protection, protected_amount, protected_lsa, protected_lsdba,
                                            mpaa_triggered_on, small_pots_taken, section24_finance_costs_bf, capital_losses_bf)
  select new_case.id, p.client_id, p.person_id, p.age_at_death,
         p.lsa_used, p.lsdba_used, p.pension_protection, p.protected_amount, p.protected_lsa, p.protected_lsdba,
         p.mpaa_triggered_on, p.small_pots_taken, p.section24_finance_costs_bf, p.capital_losses_bf
  from public.case_person_profiles p
  where p.case_id = src.id;

  -- 4. Assumption overrides, values and uprating rules (FAT-49, FAT-145): the
  -- case's, and its copied scenarios' (found through cloned_from_scenario_id).
  insert into public.assumption_overrides (scope, case_id, scenario_id, key, from_tax_year, to_tax_year, value, note, uprate_by)
  select o.scope, new_case.id, ns.id, o.key, o.from_tax_year, o.to_tax_year, o.value, o.note, o.uprate_by
  from public.assumption_overrides o
  left join public.scenarios ns on ns.case_id = new_case.id and ns.cloned_from_scenario_id = o.scenario_id
  where o.case_id = src.id
    and (o.scope = 'case' or ns.id is not null);

  -- 5. Incomes and their details (FAT-20). Amounts are copied as entered; the
  -- adviser updates them for the new review.
  for i in select * from public.incomes where case_id = src.id order by created_at, id loop
    insert into public.incomes (case_id, client_id, person_id, income_type, description, amount, frequency,
                                start_tax_year, end_tax_year, escalation_type, escalation_rate, certainty)
    values (new_case.id, i.client_id, i.person_id, i.income_type, i.description, i.amount, i.frequency,
            i.start_tax_year, i.end_tax_year, i.escalation_type, i.escalation_rate, i.certainty)
    returning id into new_id;
    income_map := income_map || jsonb_build_object(i.id::text, new_id);

    insert into public.employment_details (income_id, employment_basis, bonus_amount, is_director)
    select new_id, e.employment_basis, e.bonus_amount, e.is_director
    from public.employment_details e where e.income_id = i.id;

    insert into public.self_employment_details (income_id, uses_trading_allowance)
    select new_id, d.uses_trading_allowance
    from public.self_employment_details d where d.income_id = i.id;
  end loop;

  -- 6. State Pensions (FAT-63), as entered.
  insert into public.state_pensions (case_id, client_id, person_id, forecast_weekly, basic_weekly, additional_weekly, weekly_as_at,
                                     qualifying_years, qualifying_years_as_at, continue_accruing, deferral_years)
  select new_case.id, sp.client_id, sp.person_id, sp.forecast_weekly, sp.basic_weekly, sp.additional_weekly, sp.weekly_as_at,
         sp.qualifying_years, sp.qualifying_years_as_at, sp.continue_accruing, sp.deferral_years
  from public.state_pensions sp
  where sp.case_id = src.id;

  -- 6b. Scenario choices about State Pensions (FAT-159), for the copied scenarios. The
  -- new State Pension is found by person (one per person per case).
  insert into public.scenario_events (case_id, scenario_id, event_type, person_id, state_pension_id, trigger_kind, trigger_value, params, sort_order)
  select new_case.id, ns.id, e.event_type, e.person_id, nsp.id, e.trigger_kind, e.trigger_value, e.params, e.sort_order
  from public.scenario_events e
  join public.state_pensions osp on osp.id = e.state_pension_id
  join public.state_pensions nsp on nsp.case_id = new_case.id and nsp.person_id = osp.person_id
  join public.scenarios ns on ns.case_id = new_case.id and ns.cloned_from_scenario_id = e.scenario_id
  where e.case_id = src.id;

  -- 7. Defined benefit pensions (FAT-64), as entered, in the order they were added,
  -- each with its scenario choices (FAT-159) for the copied scenarios.
  for scheme in select * from public.db_pensions where case_id = src.id order by created_at, id loop
    insert into public.db_pensions (case_id, client_id, person_id, scheme_name, annual_pension, pension_as_at, in_payment,
                                    normal_retirement_age, start_age_years, start_age_months,
                                    revaluation_type, revaluation_rate, revaluation_cap, increase_type, increase_rate, increase_cap,
                                    early_retirement_factor, late_retirement_factor, commutation_factor, tax_free_cash, tax_free_cash_amount,
                                    survivor_rate, cetv, cetv_as_at)
    values (new_case.id, scheme.client_id, scheme.person_id, scheme.scheme_name, scheme.annual_pension, scheme.pension_as_at, scheme.in_payment,
            scheme.normal_retirement_age, scheme.start_age_years, scheme.start_age_months,
            scheme.revaluation_type, scheme.revaluation_rate, scheme.revaluation_cap, scheme.increase_type, scheme.increase_rate, scheme.increase_cap,
            scheme.early_retirement_factor, scheme.late_retirement_factor, scheme.commutation_factor, scheme.tax_free_cash, scheme.tax_free_cash_amount,
            scheme.survivor_rate, scheme.cetv, scheme.cetv_as_at)
    returning id into new_id;

    insert into public.scenario_events (case_id, scenario_id, event_type, person_id, db_pension_id, trigger_kind, trigger_value, params, sort_order)
    select new_case.id, ns.id, e.event_type, e.person_id, new_id, e.trigger_kind, e.trigger_value, e.params, e.sort_order
    from public.scenario_events e
    join public.scenarios ns on ns.case_id = new_case.id and ns.cloned_from_scenario_id = e.scenario_id
    where e.db_pension_id = scheme.id;
  end loop;

  -- 8. Annuities in payment (FAT-65), as entered, in the order they were added.
  insert into public.annuities (case_id, client_id, person_id, provider, annual_amount, amount_as_at,
                                increase_type, increase_rate, increase_cap, end_date, guarantee_years,
                                joint_life_person_id, joint_life_rate)
  select new_case.id, a.client_id, a.person_id, a.provider, a.annual_amount, a.amount_as_at,
         a.increase_type, a.increase_rate, a.increase_cap, a.end_date, a.guarantee_years,
         a.joint_life_person_id, a.joint_life_rate
  from public.annuities a
  where a.case_id = src.id
  order by a.created_at, a.id;

  -- 9. Assets (FAT-67 DC pensions, FAT-73 cash accounts, FAT-78 property, FAT-89 GIAs), as entered, in the order they were added,
  -- each with its owners' shares, its details, a property's residence periods (FAT-90) and its withdrawal plans or sales.
  for src_asset in select * from public.assets where case_id = src.id order by created_at, id loop
    -- a plan a scenario created (FAT-172) goes with that scenario's copy, or not at all if the scenario isn't copied
    new_scenario_id := null;
    if src_asset.scenario_id is not null then
      select ns.id into new_scenario_id from public.scenarios ns where ns.case_id = new_case.id and ns.cloned_from_scenario_id = src_asset.scenario_id;
      if new_scenario_id is null then
        continue;
      end if;
    end if;
    insert into public.assets (case_id, client_id, category, asset_type, name, current_value, value_as_at, growth_rate, annual_charge, notes, scenario_id)
    values (new_case.id, src_asset.client_id, src_asset.category, src_asset.asset_type, src_asset.name, src_asset.current_value,
            src_asset.value_as_at, src_asset.growth_rate, src_asset.annual_charge, src_asset.notes, new_scenario_id)
    returning id into new_id;
    asset_map := asset_map || jsonb_build_object(src_asset.id::text, new_id);

    insert into public.asset_ownership (asset_id, case_id, client_id, person_id, share)
    select new_id, new_case.id, ao.client_id, ao.person_id, ao.share
    from public.asset_ownership ao where ao.asset_id = src_asset.id;

    insert into public.dc_pension_details (asset_id, case_id, pension_type, crystallised_value, tfc_rate, protected_pension_age)
    select new_id, new_case.id, dd.pension_type, dd.crystallised_value, dd.tfc_rate, dd.protected_pension_age
    from public.dc_pension_details dd where dd.asset_id = src_asset.id;

    insert into public.cash_details (asset_id, case_id, account_type, interest_rate, is_cash_isa)
    select new_id, new_case.id, cd.account_type, cd.interest_rate, cd.is_cash_isa
    from public.cash_details cd where cd.asset_id = src_asset.id;

    insert into public.property_details (asset_id, case_id, property_use, purchase_price, purchase_date, purchase_costs, capital_improvements, joint_tenancy, annual_finance_costs)
    select new_id, new_case.id, pd.property_use, pd.purchase_price, pd.purchase_date, pd.purchase_costs, pd.capital_improvements, pd.joint_tenancy, pd.annual_finance_costs
    from public.property_details pd where pd.asset_id = src_asset.id;

    -- its periods lived in as the main home (FAT-90)
    insert into public.property_residence_periods (asset_id, case_id, from_date, to_date)
    select new_id, new_case.id, rp.from_date, rp.to_date
    from public.property_residence_periods rp where rp.asset_id = src_asset.id;

    insert into public.investment_details (asset_id, case_id, wrapper, base_cost, yield_rate, income_treatment)
    select new_id, new_case.id, idt.wrapper, idt.base_cost, idt.yield_rate, idt.income_treatment
    from public.investment_details idt where idt.asset_id = src_asset.id;

    -- its withdrawal plans (FAT-68), for the copied scenarios
    insert into public.scenario_events (case_id, scenario_id, event_type, person_id, dc_pension_id, trigger_kind, trigger_value, params, sort_order)
    select new_case.id, ns.id, e.event_type, e.person_id, new_id, e.trigger_kind, e.trigger_value, e.params, e.sort_order
    from public.scenario_events e
    join public.scenarios ns on ns.case_id = new_case.id and ns.cloned_from_scenario_id = e.scenario_id
    where e.dc_pension_id = src_asset.id;

    -- its sales (FAT-89), for the copied scenarios
    insert into public.scenario_events (case_id, scenario_id, event_type, person_id, investment_id, trigger_kind, trigger_value, params, sort_order)
    select new_case.id, ns.id, e.event_type, e.person_id, new_id, e.trigger_kind, e.trigger_value, e.params, e.sort_order
    from public.scenario_events e
    join public.scenarios ns on ns.case_id = new_case.id and ns.cloned_from_scenario_id = e.scenario_id
    where e.investment_id = src_asset.id;

    -- its sale (FAT-90), for the copied scenarios
    insert into public.scenario_events (case_id, scenario_id, event_type, person_id, property_id, trigger_kind, trigger_value, params, sort_order)
    select new_case.id, ns.id, e.event_type, e.person_id, new_id, e.trigger_kind, e.trigger_value, e.params, e.sort_order
    from public.scenario_events e
    join public.scenarios ns on ns.case_id = new_case.id and ns.cloned_from_scenario_id = e.scenario_id
    where e.property_id = src_asset.id;

    -- investment bonds (FAT-93): their details, premiums and withdrawals
    insert into public.bond_details (asset_id, case_id, wrapper, withdrawals_to_date, gains_taxed, allowance_available)
    select new_id, new_case.id, bd.wrapper, bd.withdrawals_to_date, bd.gains_taxed, bd.allowance_available
    from public.bond_details bd where bd.asset_id = src_asset.id;

    insert into public.bond_premiums (asset_id, case_id, premium_date, amount, segments)
    select new_id, new_case.id, bp.premium_date, bp.amount, bp.segments
    from public.bond_premiums bp where bp.asset_id = src_asset.id
    order by bp.premium_date, bp.created_at, bp.id;

    -- VCT, EIS and SEIS subscriptions (FAT-98)
    insert into public.subscription_lots (asset_id, case_id, subscription_date, amount, relief_rate, relief_amount, claim_tax_year)
    select new_id, new_case.id, sl2.subscription_date, sl2.amount, sl2.relief_rate, sl2.relief_amount, sl2.claim_tax_year
    from public.subscription_lots sl2 where sl2.asset_id = src_asset.id
    order by sl2.subscription_date, sl2.created_at, sl2.id;

    insert into public.scenario_events (case_id, scenario_id, event_type, person_id, bond_id, trigger_kind, trigger_value, params, sort_order)
    select new_case.id, ns.id, e.event_type, e.person_id, new_id, e.trigger_kind, e.trigger_value, e.params, e.sort_order
    from public.scenario_events e
    join public.scenarios ns on ns.case_id = new_case.id and ns.cloned_from_scenario_id = e.scenario_id
    where e.bond_id = src_asset.id;
  end loop;

  -- 10. Rental incomes' details (FAT-78): the copied income and its copied property.
  insert into public.rental_details (income_id, case_id, property_asset_id, void_months, annual_expenses, rent_a_room, gross_yield)
  select (income_map->>rd.income_id::text)::uuid, new_case.id, (asset_map->>rd.property_asset_id::text)::uuid, rd.void_months, rd.annual_expenses, rd.rent_a_room, rd.gross_yield
  from public.rental_details rd
  where rd.case_id = src.id;

  -- 11. Pension contributions (FAT-82): the copied pot, and the copied employment if linked; Gift Aid (FAT-83) has no pot.
  insert into public.contributions (case_id, client_id, person_id, asset_id, charity_name, employment_income_id, method,
                                    employee_basis, employee_value, employee_amount_is_net, employer_basis, employer_value,
                                    frequency, start_tax_year, end_tax_year, escalation_type, escalation_rate)
  select new_case.id, c.client_id, c.person_id, (asset_map->>c.asset_id::text)::uuid, c.charity_name, (income_map->>c.employment_income_id::text)::uuid, c.method,
         c.employee_basis, c.employee_value, c.employee_amount_is_net, c.employer_basis, c.employer_value,
         c.frequency, c.start_tax_year, c.end_tax_year, c.escalation_type, c.escalation_rate
  from public.contributions c
  where c.case_id = src.id
    and (c.asset_id is null or asset_map ? c.asset_id::text) -- not into a plan of a scenario that isn't copied (FAT-172)
  order by c.created_at, c.id;

  -- 12. Student loans (FAT-86), as entered.
  insert into public.student_loans (case_id, client_id, person_id, plan, balance, balance_as_at, first_repayment_tax_year, first_loan_before_cutoff)
  select new_case.id, sl.client_id, sl.person_id, sl.plan, sl.balance, sl.balance_as_at, sl.first_repayment_tax_year, sl.first_loan_before_cutoff
  from public.student_loans sl
  where sl.case_id = src.id
  order by sl.created_at, sl.id;

  return new_case;
end;
$$;
