-- FAT-107: other assets and Premium Bonds (data-model.md section 4.4; board AddAsset). Rulings, 13 Dec 2026:
--
--   asset_types          + business (category business, growth from economic.businessGrowth), car and art (category
--                        tangible) and other_asset (category other). Only business has a growth setting: the others are
--                        held at value, or grow at the rate entered, so default_growth_key can now be null.
--   other_asset_details  1:1 for those four: whether its value is projected (off: held at today's value), its base cost
--                        for capital gains tax (null: no gain is worked out), whether it's a wasting asset (art and
--                        other only: exempt from CGT, TCGA 1992 s45) and whether business relief applies (business only,
--                        for inheritance tax in Phase 8). A car is always exempt (s263).
--   cash_details         + is_premium_bonds: prizes are tax-free (ITTOIA 2005 s693), at the rate entered; held in one name.
--   scenario_events      + asset_sale, with asset_id: sell the whole asset at the start of a tax year, at most one per
--                        asset per scenario. params {price (null: its value then), saleCostsRate (null: none)}.
--
-- Rules at the end of each transaction (check_asset_rules): the details are there; no annual charge; a projected car,
-- art or other asset has a growth rate; the wasting and business relief flags only where they apply; Premium Bonds have
-- one owner. save_other_asset() writes the asset, its owners and its details at once; save_cash_account() takes the
-- Premium Bonds flag. clone_case copies the details and the sales; duplicate_scenario copies the sales (by asset_id).

alter table public.asset_types alter column default_growth_key drop not null;
insert into public.asset_types (code, category, label, default_growth_key, sort_order) values
  ('business', 'business', 'Business', 'economic.businessGrowth', 700),
  ('car', 'tangible', 'Car', null, 710),
  ('art', 'tangible', 'Art and collectables', null, 720),
  ('other_asset', 'other', 'Other asset', null, 730);

-- ---------------------------------------------------------------------------
-- other_asset_details
-- ---------------------------------------------------------------------------
create table public.other_asset_details (
  asset_id         uuid primary key,
  owner_id         uuid not null default auth.uid() references auth.users (id) on delete cascade,
  case_id          uuid not null,
  category         text not null check (category in ('business', 'tangible', 'other')),
  project_value    boolean not null default false,
  base_cost        numeric(14,2) check (base_cost >= 0),
  is_wasting       boolean not null default false,
  business_relief  boolean not null default false,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  foreign key (asset_id, owner_id) references public.assets (id, owner_id) on delete cascade,
  foreign key (asset_id, case_id) references public.assets (id, case_id) on delete cascade,
  foreign key (asset_id, category) references public.assets (id, category) on delete cascade on update cascade
);
comment on table public.other_asset_details is 'A business, car, art and collectables or other asset''s details (FAT-107).';
comment on column public.other_asset_details.project_value is 'Its value grows at its growth rate (a business: or the business growth setting); off: held at today''s value.';
comment on column public.other_asset_details.base_cost is 'What it cost, for capital gains tax on a sale; null = not entered (no gain is worked out, with a warning).';
comment on column public.other_asset_details.is_wasting is 'A wasting asset (a predictable life of 50 years or less, TCGA 1992 s44): exempt from capital gains tax (s45). Art and other assets only.';
comment on column public.other_asset_details.business_relief is 'Business relief applies (inheritance tax, Phase 8). A business only.';

create index other_asset_details_owner_idx on public.other_asset_details (owner_id);
create index other_asset_details_case_idx  on public.other_asset_details (case_id);

create trigger other_asset_details_updated_at before update on public.other_asset_details for each row execute function public.set_updated_at();

alter table public.other_asset_details enable row level security;
revoke all on public.other_asset_details from anon;
create policy other_asset_details_select_own on public.other_asset_details for select to authenticated using (owner_id = (select auth.uid()));
create policy other_asset_details_insert_own on public.other_asset_details for insert to authenticated with check (owner_id = (select auth.uid()));
create policy other_asset_details_update_own on public.other_asset_details for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy other_asset_details_delete_own on public.other_asset_details for delete to authenticated using (owner_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- cash_details: Premium Bonds
-- ---------------------------------------------------------------------------
alter table public.cash_details add column is_premium_bonds boolean not null default false;
alter table public.cash_details add constraint cash_details_one_tax_kind check (not (is_cash_isa and is_premium_bonds));
comment on column public.cash_details.is_premium_bonds is 'Premium Bonds (FAT-107): the interest rate is the prize rate, and prizes are tax-free (ITTOIA 2005 s693). One owner.';

-- ---------------------------------------------------------------------------
-- The rules across the tables, now with other assets and Premium Bonds (otherwise as in 20261217000000)
-- ---------------------------------------------------------------------------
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
  oth     public.other_asset_details;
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
    -- Premium Bonds (FAT-107) are held in one name
    if cash.is_premium_bonds and owners <> 1 then
      raise exception using errcode = 'check_violation',
        message = 'new row violates constraint "asset_ownership_premium_bonds_one_owner": Premium Bonds have exactly one owner';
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
  elsif a.category in ('business', 'tangible', 'other') then
    -- a business, car, art and collectables, or something else (FAT-107)
    select * into oth from public.other_asset_details where asset_id = aid;
    if not found then
      raise exception using errcode = 'check_violation',
        message = 'new row violates constraint "other_asset_details_required": an asset needs its details';
    end if;
    if a.annual_charge is not null then
      raise exception using errcode = 'check_violation',
        message = 'new row violates constraint "other_asset_details_no_charge": this asset has no annual charge';
    end if;
    if oth.project_value and a.growth_rate is null and a.asset_type <> 'business' then
      raise exception using errcode = 'check_violation',
        message = 'new row violates constraint "other_asset_details_growth": a projected car, art or other asset needs a growth rate';
    end if;
    if oth.is_wasting and a.asset_type not in ('art', 'other_asset') then
      raise exception using errcode = 'check_violation',
        message = 'new row violates constraint "other_asset_details_wasting": only art and other assets can be wasting assets';
    end if;
    if oth.business_relief and a.asset_type <> 'business' then
      raise exception using errcode = 'check_violation',
        message = 'new row violates constraint "other_asset_details_business_relief": only a business has business relief';
    end if;
  end if;
  return null;
end;
$$;
revoke execute on function public.check_asset_rules() from public, anon, authenticated;

create constraint trigger other_asset_details_rules
  after insert or update or delete on public.other_asset_details
  deferrable initially deferred
  for each row execute function public.check_asset_rules();

-- ---------------------------------------------------------------------------
-- save_other_asset: creates (p_id null) or replaces a business, car, art or other asset, its owners and its details in
-- one go. p_asset (with asset_type) and p_details are the columns as JSON; p_owners is [{"person_id": ..., "share": ...}].
-- The details are updated in place, so the asset's sales are kept.
-- ---------------------------------------------------------------------------
create or replace function public.save_other_asset(p_id uuid, p_asset jsonb, p_owners jsonb, p_details jsonb)
returns public.assets
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v     public.assets;
  d     public.other_asset_details;
  cat   text;
  saved public.assets;
begin
  v := jsonb_populate_record(null::public.assets, p_asset);
  d := jsonb_populate_record(null::public.other_asset_details, p_details);
  if p_owners is null or jsonb_typeof(p_owners) <> 'array' or jsonb_array_length(p_owners) = 0 then
    raise exception using errcode = 'check_violation',
      message = 'new row violates constraint "asset_ownership_total": an asset''s ownership shares must add up to 100 percent';
  end if;
  cat := case v.asset_type when 'business' then 'business' when 'car' then 'tangible' when 'art' then 'tangible' when 'other_asset' then 'other' end;
  if cat is null then
    raise exception using errcode = 'check_violation', message = 'An other asset is a business, car, art or other asset.';
  end if;

  if p_id is null then
    insert into public.assets (case_id, client_id, category, asset_type, name, current_value, value_as_at, growth_rate, notes)
    values (v.case_id, v.client_id, cat, v.asset_type, v.name, v.current_value, v.value_as_at, v.growth_rate, v.notes)
    returning * into saved;
    insert into public.other_asset_details (asset_id, case_id, category, project_value, base_cost, is_wasting, business_relief)
    values (saved.id, saved.case_id, cat, coalesce(d.project_value, false), d.base_cost, coalesce(d.is_wasting, false), coalesce(d.business_relief, false));
  else
    update public.assets set
      category = cat, asset_type = v.asset_type, name = v.name, current_value = v.current_value, value_as_at = v.value_as_at,
      growth_rate = v.growth_rate, notes = v.notes
    where id = p_id and category in ('business', 'tangible', 'other')
    returning * into saved;
    if not found then
      raise exception using errcode = 'no_data_found', message = 'Asset not found.';
    end if;
    delete from public.asset_ownership where asset_id = saved.id;
    update public.other_asset_details set
      project_value = coalesce(d.project_value, false), base_cost = d.base_cost, is_wasting = coalesce(d.is_wasting, false),
      business_relief = coalesce(d.business_relief, false)
    where asset_id = saved.id;
  end if;

  insert into public.asset_ownership (asset_id, case_id, client_id, person_id, share)
  select saved.id, saved.case_id, saved.client_id, (o->>'person_id')::uuid, (o->>'share')::numeric
  from jsonb_array_elements(p_owners) o;

  return saved;
end;
$$;
comment on function public.save_other_asset(uuid, jsonb, jsonb, jsonb)
  is 'Creates or replaces a business, car, art or other asset, its owners and its details atomically (FAT-107). Runs as the caller (RLS applies).';
revoke execute on function public.save_other_asset(uuid, jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.save_other_asset(uuid, jsonb, jsonb, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- save_cash_account: takes is_premium_bonds (otherwise as in 20261217000000)
-- ---------------------------------------------------------------------------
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

  insert into public.cash_details (asset_id, case_id, account_type, interest_rate, is_cash_isa, is_premium_bonds)
  values (saved.id, saved.case_id, coalesce(d.account_type, 'easy_access'), d.interest_rate, coalesce(d.is_cash_isa, false), coalesce(d.is_premium_bonds, false));

  return saved;
end;
$$;

-- ---------------------------------------------------------------------------
-- scenario_events: sales of other assets
-- ---------------------------------------------------------------------------
alter table public.scenario_events drop constraint scenario_events_event_type_check;
alter table public.scenario_events add constraint scenario_events_event_type_check
  check (event_type in ('defer_state_pension', 'take_db_pension', 'dc_drawdown', 'dc_ufpls', 'dc_tfc_only', 'dc_small_pot', 'investment_sale', 'property_sale', 'bond_withdrawal', 'investment_subscription', 'transfer', 'spending_change', 'liability_change', 'account_payment', 'bond_top_up', 'protection_change', 'asset_sale'));
alter table public.scenario_events drop constraint scenario_events_asset_only;
alter table public.scenario_events add constraint scenario_events_asset_only check (
  (asset_id is null and target_asset_id is null) or event_type = 'transfer'
  or (event_type in ('account_payment', 'bond_top_up') and asset_id is null)
  or (event_type = 'asset_sale' and target_asset_id is null));
alter table public.scenario_events add constraint scenario_events_asset_sale check (
  event_type <> 'asset_sale'
  or (asset_id is not null
      and state_pension_id is null and db_pension_id is null and dc_pension_id is null and investment_id is null and property_id is null and bond_id is null
      and target_asset_id is null and outgoing_id is null and liability_id is null and policy_id is null
      and trigger_kind is not distinct from 'tax_year' and coalesce(trigger_value between 2000 and 2100, false)
      and (params->'price' is null or jsonb_typeof(params->'price') = 'null'
           or coalesce(jsonb_typeof(params->'price') = 'number' and (params->>'price')::numeric >= 0, false))
      and (params->'saleCostsRate' is null or jsonb_typeof(params->'saleCostsRate') = 'null'
           or coalesce(jsonb_typeof(params->'saleCostsRate') = 'number' and (params->>'saleCostsRate')::numeric between 0 and 1, false))));
-- one sale per asset per scenario
create unique index scenario_events_one_asset_sale on public.scenario_events (scenario_id, asset_id) where event_type = 'asset_sale';

-- a sale is of a business, car, art or other asset
create or replace function public.check_asset_sale_rules()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  e public.scenario_events;
begin
  select * into e from public.scenario_events where id = new.id;
  if not found or e.event_type <> 'asset_sale' then return null; end if;
  if not exists (select 1 from public.other_asset_details where asset_id = e.asset_id) then
    raise exception using errcode = 'check_violation',
      message = 'new row violates constraint "scenario_events_asset_sale_kind": only a business, car, art or other asset is sold this way';
  end if;
  return null;
end;
$$;
revoke execute on function public.check_asset_sale_rules() from public, anon, authenticated;
create constraint trigger scenario_events_asset_sale_rules
  after insert or update on public.scenario_events
  deferrable initially deferred
  for each row execute function public.check_asset_sale_rules();

comment on table public.scenario_events is 'A scenario''s decisions: pension choices (FAT-159), DC withdrawal plans (FAT-68), investment sales (FAT-89), property sales (FAT-90), bond withdrawals (FAT-93), new VCT, EIS and SEIS subscriptions (FAT-98), transfers (FAT-173), spending changes (FAT-100), changes to liabilities (FAT-101), payments into accounts and bond top-ups (FAT-103), changes to protection policies (FAT-104) and sales of other assets (FAT-107); Phase 7 adds more types. params checked by Zod per event_type. Copied by clone_case and duplicate_scenario.';

-- ---------------------------------------------------------------------------
-- duplicate_scenario copies Premium Bonds' flag on a scenario's own cash accounts; otherwise as in 20261227000000.
-- ---------------------------------------------------------------------------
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
    insert into public.dc_pension_details (asset_id, case_id, pension_type, crystallised_value, tfc_rate, protected_pension_age, has_guaranteed_annuity_rate)
    select new_id, dd.case_id, dd.pension_type, dd.crystallised_value, dd.tfc_rate, dd.protected_pension_age, dd.has_guaranteed_annuity_rate from public.dc_pension_details dd where dd.asset_id = src_asset.id;
    insert into public.cash_details (asset_id, case_id, account_type, interest_rate, is_cash_isa, is_premium_bonds)
    select new_id, cd.case_id, cd.account_type, cd.interest_rate, cd.is_cash_isa, cd.is_premium_bonds from public.cash_details cd where cd.asset_id = src_asset.id;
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

  -- Its decisions (FAT-159), DC withdrawal plans (FAT-68), investment sales (FAT-89), property sales (FAT-90), bond withdrawals (FAT-93),
  -- transfers (FAT-173), spending changes (FAT-100), changes to liabilities (FAT-101), payments into accounts and bond top-ups
  -- (FAT-103, onto the copied plans), changes to protection policies (FAT-104) and sales of other assets (FAT-107): the same records, same case
  insert into public.scenario_events (case_id, scenario_id, event_type, person_id, state_pension_id, db_pension_id, dc_pension_id, investment_id, property_id, bond_id, asset_id, target_asset_id, outgoing_id, liability_id, policy_id, trigger_kind, trigger_value, params, sort_order)
  select e.case_id, new_scenario.id, e.event_type, e.person_id, e.state_pension_id, e.db_pension_id,
         coalesce((asset_map->>e.dc_pension_id::text)::uuid, e.dc_pension_id),
         coalesce((asset_map->>e.investment_id::text)::uuid, e.investment_id),
         e.property_id,
         coalesce((asset_map->>e.bond_id::text)::uuid, e.bond_id),
         coalesce((asset_map->>e.asset_id::text)::uuid, e.asset_id),
         coalesce((asset_map->>e.target_asset_id::text)::uuid, e.target_asset_id),
         e.outgoing_id, e.liability_id, e.policy_id,
         e.trigger_kind, e.trigger_value, e.params, e.sort_order
  from public.scenario_events e
  where e.scenario_id = src.id;

  return new_scenario;
end;
$$;


-- ---------------------------------------------------------------------------
-- clone_case copies other assets' details and sales, and the Premium Bonds flag (FAT-107); otherwise as in 20261227000000.
-- ---------------------------------------------------------------------------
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
  src_out  public.outgoings;
  src_liab public.liabilities;
  src_pol  public.protection_policies;
  -- old id -> new id, for a policy that falls with a mortgage (FAT-104)
  liability_map jsonb := '{}';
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

  -- 3. Per-person facts (FAT-48; lump sum allowances, FAT-69; MPAA trigger, FAT-70; small pots, FAT-160; capital losses, FAT-91;
  -- unused annual allowance, FAT-103).
  insert into public.case_person_profiles (case_id, client_id, person_id, age_at_death,
                                            lsa_used, lsdba_used, pension_protection, protected_amount, protected_lsa, protected_lsdba,
                                            mpaa_triggered_on, small_pots_taken, section24_finance_costs_bf, capital_losses_bf,
                                            unused_aa1, unused_aa2, unused_aa3)
  select new_case.id, p.client_id, p.person_id, p.age_at_death,
         p.lsa_used, p.lsdba_used, p.pension_protection, p.protected_amount, p.protected_lsa, p.protected_lsdba,
         p.mpaa_triggered_on, p.small_pots_taken, p.section24_finance_costs_bf, p.capital_losses_bf,
         p.unused_aa1, p.unused_aa2, p.unused_aa3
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

    insert into public.dc_pension_details (asset_id, case_id, pension_type, crystallised_value, tfc_rate, protected_pension_age, has_guaranteed_annuity_rate)
    select new_id, new_case.id, dd.pension_type, dd.crystallised_value, dd.tfc_rate, dd.protected_pension_age, dd.has_guaranteed_annuity_rate
    from public.dc_pension_details dd where dd.asset_id = src_asset.id;

    insert into public.cash_details (asset_id, case_id, account_type, interest_rate, is_cash_isa, is_premium_bonds)
    select new_id, new_case.id, cd.account_type, cd.interest_rate, cd.is_cash_isa, cd.is_premium_bonds
    from public.cash_details cd where cd.asset_id = src_asset.id;

    insert into public.property_details (asset_id, case_id, property_use, purchase_price, purchase_date, purchase_costs, capital_improvements, joint_tenancy)
    select new_id, new_case.id, pd.property_use, pd.purchase_price, pd.purchase_date, pd.purchase_costs, pd.capital_improvements, pd.joint_tenancy
    from public.property_details pd where pd.asset_id = src_asset.id;

    -- its periods lived in as the main home (FAT-90)
    insert into public.property_residence_periods (asset_id, case_id, from_date, to_date)
    select new_id, new_case.id, rp.from_date, rp.to_date
    from public.property_residence_periods rp where rp.asset_id = src_asset.id;

    insert into public.investment_details (asset_id, case_id, wrapper, base_cost, yield_rate, income_treatment)
    select new_id, new_case.id, idt.wrapper, idt.base_cost, idt.yield_rate, idt.income_treatment
    from public.investment_details idt where idt.asset_id = src_asset.id;

    -- a business, car, art or other asset (FAT-107): its details, and its sales for the copied scenarios
    insert into public.other_asset_details (asset_id, case_id, category, project_value, base_cost, is_wasting, business_relief)
    select new_id, new_case.id, od.category, od.project_value, od.base_cost, od.is_wasting, od.business_relief
    from public.other_asset_details od where od.asset_id = src_asset.id;

    insert into public.scenario_events (case_id, scenario_id, event_type, person_id, asset_id, trigger_kind, trigger_value, params, sort_order)
    select new_case.id, ns.id, e.event_type, e.person_id, new_id, e.trigger_kind, e.trigger_value, e.params, e.sort_order
    from public.scenario_events e
    join public.scenarios ns on ns.case_id = new_case.id and ns.cloned_from_scenario_id = e.scenario_id
    where e.asset_id = src_asset.id and e.event_type = 'asset_sale';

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

  -- 11b. Transfers (FAT-173), for the copied scenarios, between the copied plans (both plans must have been copied); and
  -- payments into accounts and bond top-ups (FAT-103), into a copied plan.
  insert into public.scenario_events (case_id, scenario_id, event_type, person_id, asset_id, target_asset_id, trigger_kind, trigger_value, params, sort_order)
  select new_case.id, ns.id, e.event_type, e.person_id, (asset_map->>e.asset_id::text)::uuid, (asset_map->>e.target_asset_id::text)::uuid,
         e.trigger_kind, e.trigger_value, e.params, e.sort_order
  from public.scenario_events e
  join public.scenarios ns on ns.case_id = new_case.id and ns.cloned_from_scenario_id = e.scenario_id
  where e.case_id = src.id and e.event_type in ('transfer', 'account_payment', 'bond_top_up')
    and (e.event_type <> 'transfer' or asset_map ? e.asset_id::text) and asset_map ? e.target_asset_id::text
  order by e.sort_order, e.created_at, e.id;

  -- 12. Student loans (FAT-86), as entered.
  insert into public.student_loans (case_id, client_id, person_id, plan, balance, balance_as_at, first_repayment_tax_year, first_loan_before_cutoff)
  select new_case.id, sl.client_id, sl.person_id, sl.plan, sl.balance, sl.balance_as_at, sl.first_repayment_tax_year, sl.first_loan_before_cutoff
  from public.student_loans sl
  where sl.case_id = src.id
  order by sl.created_at, sl.id;

  -- 13. Spending (FAT-100), as entered: each item with who pays it, its gift details, its steps, and the copied
  -- scenarios' changes to it.
  for src_out in select * from public.outgoings where case_id = src.id order by created_at, id loop
    insert into public.outgoings (case_id, client_id, kind, description, category, is_essential, amount, frequency, every_years,
                                  start_kind, start_tax_year, start_age, start_age_person_id, end_kind, end_tax_year, end_age, end_age_person_id,
                                  escalation_type, escalation_rate, survivor_share)
    values (new_case.id, src_out.client_id, src_out.kind, src_out.description, src_out.category, src_out.is_essential, src_out.amount, src_out.frequency, src_out.every_years,
            src_out.start_kind, src_out.start_tax_year, src_out.start_age, src_out.start_age_person_id, src_out.end_kind, src_out.end_tax_year, src_out.end_age, src_out.end_age_person_id,
            src_out.escalation_type, src_out.escalation_rate, src_out.survivor_share)
    returning id into new_id;

    insert into public.outgoing_shares (outgoing_id, case_id, client_id, person_id, share)
    select new_id, new_case.id, os.client_id, os.person_id, os.share from public.outgoing_shares os where os.outgoing_id = src_out.id;
    insert into public.gift_details (outgoing_id, case_id, client_id, recipient_person_id, recipient_name, treatment)
    select new_id, new_case.id, g.client_id, g.recipient_person_id, g.recipient_name, g.treatment from public.gift_details g where g.outgoing_id = src_out.id;
    insert into public.outgoing_steps (outgoing_id, case_id, client_id, from_kind, from_tax_year, from_age, person_id, amount, sort_order)
    select new_id, new_case.id, st.client_id, st.from_kind, st.from_tax_year, st.from_age, st.person_id, st.amount, st.sort_order
    from public.outgoing_steps st where st.outgoing_id = src_out.id order by st.sort_order, st.id;

    insert into public.scenario_events (case_id, scenario_id, event_type, person_id, outgoing_id, trigger_kind, trigger_value, params, sort_order)
    select new_case.id, ns.id, e.event_type, e.person_id, new_id, e.trigger_kind, e.trigger_value, e.params, e.sort_order
    from public.scenario_events e
    join public.scenarios ns on ns.case_id = new_case.id and ns.cloned_from_scenario_id = e.scenario_id
    where e.outgoing_id = src_out.id
    order by e.sort_order, e.created_at, e.id;
  end loop;

  -- 14. Mortgages, loans and credit (FAT-101), as entered: each with its borrowers, the copied property it's secured on and
  -- offset account (null if not copied), and the copied scenarios' changes to it.
  for src_liab in select * from public.liabilities where case_id = src.id order by created_at, id loop
    insert into public.liabilities (case_id, client_id, category, name, balance, balance_as_at, interest_rate, secured_on_asset_id,
                                    repayment_type, interest_only_part, term_end, fixed_until, reversion, reversion_margin, reversion_rate,
                                    monthly_payment, overpay_yearly, erc_rate, offset_asset_id, cleared_monthly)
    values (new_case.id, src_liab.client_id, src_liab.category, src_liab.name, src_liab.balance, src_liab.balance_as_at, src_liab.interest_rate,
            (asset_map->>src_liab.secured_on_asset_id::text)::uuid,
            src_liab.repayment_type, src_liab.interest_only_part, src_liab.term_end, src_liab.fixed_until, src_liab.reversion, src_liab.reversion_margin, src_liab.reversion_rate,
            src_liab.monthly_payment, src_liab.overpay_yearly, src_liab.erc_rate, (asset_map->>src_liab.offset_asset_id::text)::uuid, src_liab.cleared_monthly)
    returning id into new_id;
    liability_map := liability_map || jsonb_build_object(src_liab.id::text, new_id);

    insert into public.liability_ownership (liability_id, case_id, client_id, person_id, share)
    select new_id, new_case.id, lo.client_id, lo.person_id, lo.share from public.liability_ownership lo where lo.liability_id = src_liab.id;

    insert into public.scenario_events (case_id, scenario_id, event_type, person_id, liability_id, trigger_kind, trigger_value, params, sort_order)
    select new_case.id, ns.id, e.event_type, e.person_id, new_id, e.trigger_kind, e.trigger_value, e.params, e.sort_order
    from public.scenario_events e
    join public.scenarios ns on ns.case_id = new_case.id and ns.cloned_from_scenario_id = e.scenario_id
    where e.liability_id = src_liab.id
    order by e.sort_order, e.created_at, e.id;
  end loop;


  -- 15. Protection policies (FAT-104), as entered: each with its lives, the copied mortgage it falls with and the copied
  -- job it's through (null if not copied), and the copied scenarios' changes to it.
  for src_pol in select * from public.protection_policies where case_id = src.id order by created_at, id loop
    insert into public.protection_policies (case_id, client_id, policy_type, life_kind, basis, cover_amount, salary_multiple, cover_falls_with,
                                            falls_with_liability_id, cover_fall_rate, cover_shape, start_date, end_date, end_age, benefit_amount,
                                            benefit_increase, benefit_increase_rate, waiting_weeks, benefit_period, own_occupation, children_cover,
                                            premium_amount, premium_frequency, premium_basis, in_trust, payout_to, employment_income_id)
    values (new_case.id, src_pol.client_id, src_pol.policy_type, src_pol.life_kind, src_pol.basis, src_pol.cover_amount,
            case when src_pol.employment_income_id is null or income_map ? src_pol.employment_income_id::text then src_pol.salary_multiple end,
            src_pol.cover_falls_with, (liability_map->>src_pol.falls_with_liability_id::text)::uuid, src_pol.cover_fall_rate, src_pol.cover_shape,
            src_pol.start_date, src_pol.end_date, src_pol.end_age, src_pol.benefit_amount, src_pol.benefit_increase, src_pol.benefit_increase_rate,
            src_pol.waiting_weeks, src_pol.benefit_period, src_pol.own_occupation, src_pol.children_cover, src_pol.premium_amount,
            src_pol.premium_frequency, src_pol.premium_basis, src_pol.in_trust, src_pol.payout_to,
            (income_map->>src_pol.employment_income_id::text)::uuid)
    returning id into new_id;

    insert into public.policy_lives (policy_id, case_id, client_id, person_id)
    select new_id, new_case.id, pl.client_id, pl.person_id from public.policy_lives pl where pl.policy_id = src_pol.id;

    insert into public.scenario_events (case_id, scenario_id, event_type, person_id, policy_id, trigger_kind, trigger_value, params, sort_order)
    select new_case.id, ns.id, e.event_type, e.person_id, new_id, e.trigger_kind, e.trigger_value, e.params, e.sort_order
    from public.scenario_events e
    join public.scenarios ns on ns.case_id = new_case.id and ns.cloned_from_scenario_id = e.scenario_id
    where e.policy_id = src_pol.id
    order by e.sort_order, e.created_at, e.id;
  end loop;

  return new_case;
end;
$$;
