-- FAT-171: risk levels (data-model.md section 4.6; boards AddAsset, FactPensions, Assets, StressTests). Rulings, 14 Dec 2026:
--
--   assets.risk_level              1 (very cautious) to 7 (very adventurous), on every investment (not a bond) and every DC
--                                  pension, and on nothing else. Existing ones are set to 4, Balanced. Unless the plan has
--                                  its own growth rate, it grows at its level's rate, the settings economic.riskReturn1 to 7
--                                  (2% to 8% shipped, so level 4 is the 5% the investment and pension return settings had).
--   case_person_profiles           + attitude_to_risk, 1 to 7, null if not recorded: a plan above its owner's (a joint plan:
--                                  the more cautious owner's) is flagged on Assets.
--   asset_types.default_growth_key null for investments (not bonds) and DC pensions: their growth is their risk level's.
--   economic.pensionReturn         retired: every DC pension now has a risk level, so its overrides are removed.
--                                  economic.investmentReturn stays, for investment bonds only.
--
-- save_investment() and save_dc_pension() take risk_level (left out: 4); clone_case copies risk_level and the attitude to
-- risk, and duplicate_scenario copies a scenario's own plans' risk_level.

alter table public.assets add column risk_level smallint check (risk_level between 1 and 7);
update public.assets set risk_level = 4
where (category = 'investment' and asset_type not in ('onshore_bond', 'offshore_bond')) or (category = 'pension' and asset_type = 'dc_pension');
-- the update queues the assets table's deferred rule checks: run them now, so the table can be altered
set constraints all immediate;
alter table public.assets add constraint assets_risk_level_where check (
  (risk_level is not null) = ((category = 'investment' and asset_type not in ('onshore_bond', 'offshore_bond')) or (category = 'pension' and asset_type = 'dc_pension'))
);
comment on column public.assets.risk_level is 'Risk level 1 (very cautious) to 7 (very adventurous) (FAT-171): set on every investment (not a bond) and DC pension, null on other assets. Its growth, unless growth_rate is set: the setting economic.riskReturn<level>.';
comment on column public.assets.growth_rate is 'Growth a year before charges; null = its risk level''s setting (investments and DC pensions, FAT-171), else the asset type''s default_growth_key setting.';

alter table public.asset_types drop constraint if exists asset_types_default_growth_key_check;
alter table public.asset_types add constraint asset_types_default_growth_key_check check (default_growth_key ~ '^economic\.[A-Za-z0-9]+$');
update public.asset_types set default_growth_key = null where code in ('dc_pension', 'gia', 'isa', 'lisa', 'vct', 'eis', 'seis');

alter table public.case_person_profiles add column attitude_to_risk smallint check (attitude_to_risk between 1 and 7);
comment on column public.case_person_profiles.attitude_to_risk is 'Attitude to risk 1 (very cautious) to 7 (very adventurous) (FAT-171); null: not recorded. Plans above it are flagged.';

delete from public.assumption_overrides where key = 'economic.pensionReturn';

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
    insert into public.assets (case_id, client_id, category, asset_type, name, current_value, value_as_at, growth_rate, annual_charge, risk_level, notes, scenario_id)
    values (v.case_id, v.client_id, 'pension', 'dc_pension', v.name, v.current_value, v.value_as_at, v.growth_rate, v.annual_charge, coalesce(v.risk_level, 4), v.notes, v.scenario_id)
    returning * into saved;
  else
    update public.assets set
      name = v.name, current_value = v.current_value, value_as_at = v.value_as_at, growth_rate = v.growth_rate,
      annual_charge = v.annual_charge, risk_level = coalesce(v.risk_level, 4), notes = v.notes, scenario_id = v.scenario_id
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
    insert into public.assets (case_id, client_id, category, asset_type, name, current_value, value_as_at, growth_rate, annual_charge, risk_level, notes, scenario_id)
    values (v.case_id, v.client_id, 'investment', coalesce(d.wrapper, 'gia'), v.name, v.current_value, v.value_as_at, v.growth_rate, v.annual_charge, coalesce(v.risk_level, 4), v.notes, v.scenario_id)
    returning * into saved;
  else
    update public.assets set
      name = v.name, current_value = v.current_value, value_as_at = v.value_as_at, growth_rate = v.growth_rate,
      annual_charge = v.annual_charge, risk_level = coalesce(v.risk_level, 4), notes = v.notes, scenario_id = v.scenario_id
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
    insert into public.assets (case_id, client_id, category, asset_type, name, current_value, value_as_at, growth_rate, annual_charge, risk_level, notes, scenario_id)
    values (src_asset.case_id, src_asset.client_id, src_asset.category, src_asset.asset_type, src_asset.name, src_asset.current_value,
            src_asset.value_as_at, src_asset.growth_rate, src_asset.annual_charge, src_asset.risk_level, src_asset.notes, new_scenario.id)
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
                                            unused_aa1, unused_aa2, unused_aa3, attitude_to_risk)
  select new_case.id, p.client_id, p.person_id, p.age_at_death,
         p.lsa_used, p.lsdba_used, p.pension_protection, p.protected_amount, p.protected_lsa, p.protected_lsdba,
         p.mpaa_triggered_on, p.small_pots_taken, p.section24_finance_costs_bf, p.capital_losses_bf,
         p.unused_aa1, p.unused_aa2, p.unused_aa3, p.attitude_to_risk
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
    insert into public.assets (case_id, client_id, category, asset_type, name, current_value, value_as_at, growth_rate, annual_charge, risk_level, notes, scenario_id)
    values (new_case.id, src_asset.client_id, src_asset.category, src_asset.asset_type, src_asset.name, src_asset.current_value,
            src_asset.value_as_at, src_asset.growth_rate, src_asset.annual_charge, src_asset.risk_level, src_asset.notes, new_scenario_id)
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
