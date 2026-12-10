-- FAT-93: investment bonds (docs/cashflow/data-model.md, Phase 3i). Agreed with the
-- adviser on 2026-12-10:
--
--   asset_types       + onshore_bond, offshore_bond (category investment, growth from
--                     economic.investmentReturn)
--   bond_details      1:1 for a bond: the wrapper (as the asset type), and its history
--                     before the case: withdrawals taken to date, gains already taxed
--                     (earlier chargeable events) and the 5% allowance available now
--                     from the provider's statement (null = worked out as the allowance
--                     built up less the withdrawals, assuming no excess so far).
--                     Growth and charges are the asset's own growth_rate and
--                     annual_charge. A bond has no investment_details.
--   bond_premiums     one row per premium (the first, then any top-ups): its date,
--                     amount and number of segments. The 5% allowance (ITTOIA 2005
--                     s507) runs per premium, for 20 policy years.
--   scenario_events   + bond_withdrawal: withdrawals taken on 6 April of a tax year,
--                     once or each year to an end year; names its bond (bond_id) and
--                     starts in a tax year (trigger_kind 'tax_year').
--
-- The lives assured are the owners. Future top-ups come with Phase 4's contributions.
--
-- Rules, checked at the end of each transaction (check_asset_rules): a bond has its
-- bond details (matching its type) and no investment details, at least one premium,
-- and no premium after the valuation date; any other investment has investment
-- details and no bond details. save_bond() writes the asset, its owners, its details
-- and its premiums at once. clone_case copies the details, premiums and withdrawals;
-- duplicate_scenario copies the withdrawals. Otherwise check_asset_rules is unchanged
-- from 20261209000000_gia.sql, duplicate_scenario from 20261210000000_property_sales.sql
-- and clone_case from 20261211000000_capital_losses_bf.sql.

insert into public.asset_types (code, category, label, default_growth_key, sort_order)
values ('onshore_bond', 'investment', 'Onshore investment bond', 'economic.investmentReturn', 410),
       ('offshore_bond', 'investment', 'Offshore investment bond', 'economic.investmentReturn', 420);

-- ---------------------------------------------------------------------------
-- bond_details
-- ---------------------------------------------------------------------------
create table public.bond_details (
  asset_id             uuid primary key,
  owner_id             uuid not null default auth.uid() references auth.users (id) on delete cascade,
  case_id              uuid not null,
  category             text not null default 'investment' check (category = 'investment'),
  wrapper              text not null check (wrapper in ('onshore_bond', 'offshore_bond')),
  withdrawals_to_date  numeric(14,2) not null default 0 check (withdrawals_to_date >= 0),
  gains_taxed          numeric(14,2) not null default 0 check (gains_taxed >= 0),
  allowance_available  numeric(14,2) check (allowance_available >= 0),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  unique (asset_id, case_id),
  foreign key (asset_id, owner_id) references public.assets (id, owner_id) on delete cascade,
  foreign key (asset_id, case_id) references public.assets (id, case_id) on delete cascade,
  foreign key (asset_id, category) references public.assets (id, category) on delete cascade on update cascade
);
comment on table public.bond_details is 'An investment bond''s details (FAT-93).';
comment on column public.bond_details.wrapper is 'onshore_bond or offshore_bond, as the asset type.';
comment on column public.bond_details.withdrawals_to_date is 'Withdrawals (part surrenders) taken before the valuation date, for the gain on a later surrender (ITTOIA 2005 s491).';
comment on column public.bond_details.gains_taxed is 'Gains from earlier chargeable events (excesses over the 5% allowance), taken off the gain on a later surrender.';
comment on column public.bond_details.allowance_available is 'The 5% allowance available at the valuation date, this policy year''s included, from the provider''s statement; null = the allowance built up less the withdrawals, assuming no excess so far.';

create index bond_details_owner_idx on public.bond_details (owner_id);
create index bond_details_case_idx  on public.bond_details (case_id);

create trigger bond_details_updated_at before update on public.bond_details for each row execute function public.set_updated_at();

alter table public.bond_details enable row level security;
revoke all on public.bond_details from anon;
create policy bond_details_select_own on public.bond_details for select to authenticated using (owner_id = (select auth.uid()));
create policy bond_details_insert_own on public.bond_details for insert to authenticated with check (owner_id = (select auth.uid()));
create policy bond_details_update_own on public.bond_details for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy bond_details_delete_own on public.bond_details for delete to authenticated using (owner_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- bond_premiums
-- ---------------------------------------------------------------------------
create table public.bond_premiums (
  id            uuid primary key default gen_random_uuid(),
  owner_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  asset_id      uuid not null,
  case_id       uuid not null,
  premium_date  date not null,
  amount        numeric(14,2) not null check (amount > 0),
  segments      integer not null default 1 check (segments between 1 and 10000),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  foreign key (asset_id, case_id) references public.bond_details (asset_id, case_id) on delete cascade,
  foreign key (asset_id, owner_id) references public.assets (id, owner_id) on delete cascade
);
comment on table public.bond_premiums is 'A bond''s premiums: the first and any top-ups (FAT-93). The 5% allowance runs per premium, for 20 policy years (ITTOIA 2005 s507).';
comment on column public.bond_premiums.segments is 'The policies (segments) the premium bought, which can be surrendered one by one (FAT-94).';

create index bond_premiums_asset_idx on public.bond_premiums (asset_id, case_id);
create index bond_premiums_owner_idx on public.bond_premiums (owner_id);

create trigger bond_premiums_updated_at before update on public.bond_premiums for each row execute function public.set_updated_at();

alter table public.bond_premiums enable row level security;
revoke all on public.bond_premiums from anon;
create policy bond_premiums_select_own on public.bond_premiums for select to authenticated using (owner_id = (select auth.uid()));
create policy bond_premiums_insert_own on public.bond_premiums for insert to authenticated with check (owner_id = (select auth.uid()));
create policy bond_premiums_update_own on public.bond_premiums for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy bond_premiums_delete_own on public.bond_premiums for delete to authenticated using (owner_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- The rules across the asset tables, now with bonds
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
      if not exists (select 1 from public.bond_premiums where asset_id = aid) then
        raise exception using errcode = 'check_violation',
          message = 'new row violates constraint "bond_premiums_required": a bond needs at least one premium';
      end if;
      if exists (select 1 from public.bond_premiums where asset_id = aid and premium_date > a.value_as_at) then
        raise exception using errcode = 'check_violation',
          message = 'new row violates constraint "bond_premiums_date": a premium can''t be after the valuation date';
      end if;
    else
      if not exists (select 1 from public.investment_details where asset_id = aid) then
        raise exception using errcode = 'check_violation',
          message = 'new row violates constraint "investment_details_required": an investment needs its details';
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

create constraint trigger bond_details_rules
  after insert or update or delete on public.bond_details
  deferrable initially deferred
  for each row execute function public.check_asset_rules();

create constraint trigger bond_premiums_rules
  after insert or update or delete on public.bond_premiums
  deferrable initially deferred
  for each row execute function public.check_asset_rules();

-- ---------------------------------------------------------------------------
-- save_bond: the asset, its owners, its details and its premiums at once
-- ---------------------------------------------------------------------------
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
  if p_premiums is null or jsonb_typeof(p_premiums) <> 'array' or jsonb_array_length(p_premiums) = 0 then
    raise exception using errcode = 'check_violation',
      message = 'new row violates constraint "bond_premiums_required": a bond needs at least one premium';
  end if;

  if p_id is null then
    insert into public.assets (case_id, client_id, category, asset_type, name, current_value, value_as_at, growth_rate, annual_charge, notes)
    values (v.case_id, v.client_id, 'investment', d.wrapper, v.name, v.current_value, v.value_as_at, v.growth_rate, v.annual_charge, v.notes)
    returning * into saved;
  else
    -- the wrapper can change: the asset type follows it (the details are checked against it at commit)
    update public.assets set
      asset_type = d.wrapper, name = v.name, current_value = v.current_value, value_as_at = v.value_as_at, growth_rate = v.growth_rate,
      annual_charge = v.annual_charge, notes = v.notes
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
comment on function public.save_bond(uuid, jsonb, jsonb, jsonb, jsonb)
  is 'Creates or replaces an investment bond, its owners, its details and its premiums atomically (FAT-93). Runs as the caller (RLS applies).';
revoke execute on function public.save_bond(uuid, jsonb, jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.save_bond(uuid, jsonb, jsonb, jsonb, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- scenario_events: bond withdrawals
-- ---------------------------------------------------------------------------
alter table public.scenario_events add column bond_id uuid;
alter table public.scenario_events
  add constraint scenario_events_bond_fkey foreign key (bond_id, case_id)
    references public.bond_details (asset_id, case_id) on delete cascade;
comment on column public.scenario_events.bond_id is 'The bond a withdrawal is from (FAT-93); deleting the bond deletes its withdrawals.';
create index scenario_events_bond_idx on public.scenario_events (bond_id, case_id);

alter table public.scenario_events drop constraint scenario_events_event_type_check;
alter table public.scenario_events add constraint scenario_events_event_type_check
  check (event_type in ('defer_state_pension', 'take_db_pension', 'dc_drawdown', 'dc_ufpls', 'dc_tfc_only', 'dc_small_pot', 'investment_sale', 'property_sale', 'bond_withdrawal'));

alter table public.scenario_events add constraint scenario_events_bond_only check (
  bond_id is null or event_type = 'bond_withdrawal');
alter table public.scenario_events add constraint scenario_events_bond_withdrawal check (
  event_type <> 'bond_withdrawal'
  or (bond_id is not null and state_pension_id is null and db_pension_id is null and dc_pension_id is null and investment_id is null and property_id is null
      and trigger_kind is not distinct from 'tax_year' and coalesce(trigger_value between 2000 and 2100, false)));

comment on table public.scenario_events is 'A scenario''s decisions: pension choices (FAT-159), DC withdrawal plans (FAT-68), investment sales (FAT-89), property sales (FAT-90) and bond withdrawals (FAT-93); Phase 7 adds more types. params checked by Zod per event_type. Copied by clone_case and duplicate_scenario.';

-- ---------------------------------------------------------------------------
-- duplicate_scenario also copies bond_id.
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

  -- Its decisions (FAT-159), DC withdrawal plans (FAT-68), investment sales (FAT-89), property sales (FAT-90) and bond withdrawals (FAT-93): the same records, same case
  insert into public.scenario_events (case_id, scenario_id, event_type, person_id, state_pension_id, db_pension_id, dc_pension_id, investment_id, property_id, bond_id, trigger_kind, trigger_value, params, sort_order)
  select e.case_id, new_scenario.id, e.event_type, e.person_id, e.state_pension_id, e.db_pension_id, e.dc_pension_id, e.investment_id, e.property_id, e.bond_id, e.trigger_kind, e.trigger_value, e.params, e.sort_order
  from public.scenario_events e
  where e.scenario_id = src.id;

  return new_scenario;
end;
$$;

-- ---------------------------------------------------------------------------
-- clone_case copies bond details, premiums and withdrawals.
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
  -- old id -> new id, for rental_details (an income and its property, FAT-78)
  income_map jsonb := '{}';
  asset_map  jsonb := '{}';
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
    insert into public.assets (case_id, client_id, category, asset_type, name, current_value, value_as_at, growth_rate, annual_charge, notes)
    values (new_case.id, src_asset.client_id, src_asset.category, src_asset.asset_type, src_asset.name, src_asset.current_value,
            src_asset.value_as_at, src_asset.growth_rate, src_asset.annual_charge, src_asset.notes)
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
