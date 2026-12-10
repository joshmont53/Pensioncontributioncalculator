-- FAT-98: VCT, EIS and SEIS holdings, their subscriptions (lots), and new subscriptions as a
-- scenario choice. Design: docs/superpowers/specs/2026-12-10-venture-capital-design.md
-- (approved by the adviser, 10 Dec 2026).
--
--   asset_types         + vct, eis, seis (category investment, growth from economic.investmentReturn)
--   investment_details  wrapper may be 'vct', 'eis' or 'seis'; base cost 0 (the lots carry the cost)
--   subscription_lots   one row per existing subscription: date, amount, the relief rate and
--                       amount given (null rate: none, e.g. shares bought second-hand) and the
--                       tax year it was claimed in. Each lot has its own holding clock.
--   check_asset_rules   one owner; lots only on these holdings, on or before the valuation date
--   scenario_events     investment_subscription: a new subscription into a holding (params:
--                       amount, endTaxYear, increase, increaseRate, carryBack), checked by Zod
--   clone_case          copies the lots (scenario events already follow investment_id)
--
-- check_asset_rules is otherwise unchanged from 20261214000000_lifetime_isa.sql; clone_case from
-- 20261212000000_investment_bonds.sql. duplicate_scenario copies investment_id already.

insert into public.asset_types (code, category, label, default_growth_key, sort_order)
values ('vct', 'investment', 'Venture capital trust', 'economic.investmentReturn', 430),
       ('eis', 'investment', 'Enterprise Investment Scheme', 'economic.investmentReturn', 440),
       ('seis', 'investment', 'Seed Enterprise Investment Scheme', 'economic.investmentReturn', 450);

alter table public.investment_details drop constraint investment_details_wrapper_check;
alter table public.investment_details add constraint investment_details_wrapper_check check (wrapper in ('gia', 'isa', 'lisa', 'vct', 'eis', 'seis'));
comment on column public.investment_details.wrapper is 'The tax wrapper: gia (FAT-89), isa, a stocks and shares ISA (FAT-167), lisa, a Lifetime ISA (FAT-97), or vct, eis, seis (FAT-98). Matches the asset''s type.';
comment on column public.investment_details.base_cost is 'The section 104 pool''s allowable cost on the valuation date (TCGA 1992 s104), for capital gains tax on sales; 0 for an ISA, a Lifetime ISA, or a VCT, EIS or SEIS holding (whose lots carry the cost).';

-- ---------------------------------------------------------------------------
-- subscription_lots
-- ---------------------------------------------------------------------------
create table public.subscription_lots (
  id                 uuid primary key default gen_random_uuid(),
  owner_id           uuid not null default auth.uid() references auth.users (id) on delete cascade,
  asset_id           uuid not null,
  case_id            uuid not null,
  subscription_date  date not null,
  amount             numeric(14,2) not null check (amount > 0),
  relief_rate        numeric(5,4) check (relief_rate between 0 and 1),
  relief_amount      numeric(14,2) check (relief_amount >= 0),
  claim_tax_year     smallint check (claim_tax_year between 2000 and 2100),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint subscription_lots_claim check (relief_rate is null or claim_tax_year is not null),
  constraint subscription_lots_relief check (relief_amount is null or (relief_rate is not null and relief_amount <= round(relief_rate * amount, 2))),
  foreign key (asset_id, case_id) references public.investment_details (asset_id, case_id) on delete cascade,
  foreign key (asset_id, owner_id) references public.assets (id, owner_id) on delete cascade
);
comment on table public.subscription_lots is 'A VCT, EIS or SEIS holding''s subscriptions (FAT-98): each has its own holding clock for the relief and CGT, and its dates are kept for business property relief (FAT-125) and the reliefs in FAT-170.';
comment on column public.subscription_lots.relief_rate is 'The income tax relief rate claimed; null for none (e.g. shares bought second-hand).';
comment on column public.subscription_lots.relief_amount is 'The relief actually given, where less than rate × amount (the tax was too small); null means rate × amount. Clawback is limited to it.';
comment on column public.subscription_lots.claim_tax_year is 'The tax year the relief was claimed in: the year of the subscription, or the year before for an EIS or SEIS carry-back.';

create index subscription_lots_asset_idx on public.subscription_lots (asset_id, case_id);
create index subscription_lots_owner_idx on public.subscription_lots (owner_id);
create trigger subscription_lots_updated_at before update on public.subscription_lots for each row execute function public.set_updated_at();

alter table public.subscription_lots enable row level security;
revoke all on public.subscription_lots from anon;
create policy subscription_lots_select_own on public.subscription_lots for select to authenticated using (owner_id = (select auth.uid()));
create policy subscription_lots_insert_own on public.subscription_lots for insert to authenticated with check (owner_id = (select auth.uid()));
create policy subscription_lots_update_own on public.subscription_lots for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy subscription_lots_delete_own on public.subscription_lots for delete to authenticated using (owner_id = (select auth.uid()));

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

create constraint trigger subscription_lots_rules
  after insert or update or delete on public.subscription_lots
  deferrable initially deferred
  for each row execute function public.check_asset_rules();

-- ---------------------------------------------------------------------------
-- scenario_events: new subscriptions
-- ---------------------------------------------------------------------------
alter table public.scenario_events drop constraint scenario_events_event_type_check;
alter table public.scenario_events add constraint scenario_events_event_type_check
  check (event_type in ('defer_state_pension', 'take_db_pension', 'dc_drawdown', 'dc_ufpls', 'dc_tfc_only', 'dc_small_pot', 'investment_sale', 'property_sale', 'bond_withdrawal', 'investment_subscription'));

alter table public.scenario_events drop constraint scenario_events_investment_only;
alter table public.scenario_events add constraint scenario_events_investment_only check (
  investment_id is null or event_type in ('investment_sale', 'investment_subscription'));
alter table public.scenario_events add constraint scenario_events_investment_subscription check (
  event_type <> 'investment_subscription'
  or (investment_id is not null and state_pension_id is null and db_pension_id is null and dc_pension_id is null and property_id is null and bond_id is null
      and trigger_kind is not distinct from 'tax_year' and coalesce(trigger_value between 2000 and 2100, false)
      and coalesce((params->>'amount')::numeric > 0, false)
      and (params->>'endTaxYear' is null or (params->>'endTaxYear')::numeric >= trigger_value)));

comment on table public.scenario_events is 'A scenario''s decisions: pension choices (FAT-159), DC withdrawal plans (FAT-68), investment sales (FAT-89), property sales (FAT-90), bond withdrawals (FAT-93) and new VCT, EIS and SEIS subscriptions (FAT-98); Phase 7 adds more types. params checked by Zod per event_type. Copied by clone_case and duplicate_scenario.';

-- ---------------------------------------------------------------------------
-- clone_case copies the lots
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
