-- FAT-103: contributions with the ISA and pension annual allowance checks.
--
--   case_person_profiles.unused_aa1..3   unused pension annual allowance 1, 2 and 3 tax years before the case, £, to
--                                        carry forward; null: not a member of a registered pension scheme then, or none
--   scenario_events                      account_payment (into an ISA, general investment account or cash account) and
--                                        bond_top_up (a new premium into a bond), each with target_asset_id, the plan
--                                        it's paid into, and person_id, the payer (null: a joint plan, its owners pay)
--   check_payment_rules                  the plan's kind, that the payer owns it (or it's joint), and that a plan a
--                                        scenario created is only paid into in that scenario
--   clone_case                           copies the new columns and events. Otherwise as in 20261225000000.

-- ---------------------------------------------------------------------------
-- case_person_profiles: unused annual allowance before the case
-- ---------------------------------------------------------------------------
alter table public.case_person_profiles
  add column unused_aa1 numeric(14,2) check (unused_aa1 >= 0),
  add column unused_aa2 numeric(14,2) check (unused_aa2 >= 0),
  add column unused_aa3 numeric(14,2) check (unused_aa3 >= 0);
comment on column public.case_person_profiles.unused_aa1 is 'Unused pension annual allowance in the tax year before the case (FAT-103), to carry forward; null: not a member then, or none.';
comment on column public.case_person_profiles.unused_aa2 is 'Unused pension annual allowance 2 tax years before the case (FAT-103); null: not a member then, or none.';
comment on column public.case_person_profiles.unused_aa3 is 'Unused pension annual allowance 3 tax years before the case (FAT-103); null: not a member then, or none.';

-- ---------------------------------------------------------------------------
-- scenario_events: payments into accounts and bond top-ups (params camelCase, as every event type's)
-- ---------------------------------------------------------------------------
alter table public.scenario_events drop constraint scenario_events_event_type_check;
alter table public.scenario_events add constraint scenario_events_event_type_check
  check (event_type in ('defer_state_pension', 'take_db_pension', 'dc_drawdown', 'dc_ufpls', 'dc_tfc_only', 'dc_small_pot', 'investment_sale', 'property_sale', 'bond_withdrawal', 'investment_subscription', 'transfer', 'spending_change', 'liability_change', 'account_payment', 'bond_top_up'));
alter table public.scenario_events add constraint scenario_events_payment check (
  event_type not in ('account_payment', 'bond_top_up')
  or (target_asset_id is not null
      and state_pension_id is null and db_pension_id is null and dc_pension_id is null and investment_id is null and property_id is null and bond_id is null
      and asset_id is null and outgoing_id is null and liability_id is null
      and trigger_kind is not distinct from 'tax_year' and coalesce(trigger_value between 2000 and 2100, false)
      and (params->'endTaxYear' is null or jsonb_typeof(params->'endTaxYear') = 'null'
           or coalesce((params->>'endTaxYear')::numeric >= trigger_value and params->>'frequency' <> 'one_off', false))
      and (event_type <> 'account_payment' or (
            coalesce(jsonb_typeof(params->'amount') = 'number' and (params->>'amount')::numeric > 0, false)
            and coalesce(params->>'frequency' in ('annual', 'monthly', 'one_off'), false)
            and coalesce(params->>'increase' in ('none', 'cpi', 'earnings', 'fixed'), false)
            and coalesce(params->>'paidFrom' in ('cash', 'surplus'), false)))
      and (event_type <> 'bond_top_up' or (
            coalesce(jsonb_typeof(params->'premium') = 'number' and (params->>'premium')::numeric > 0, false)
            and coalesce(jsonb_typeof(params->'segments') = 'number' and (params->>'segments')::numeric between 1 and 10000, false)
            and coalesce(params->>'frequency' in ('one_off', 'annual'), false)))));
comment on table public.scenario_events is 'A scenario''s decisions: pension choices (FAT-159), DC withdrawal plans (FAT-68), investment sales (FAT-89), property sales (FAT-90), bond withdrawals (FAT-93), new VCT, EIS and SEIS subscriptions (FAT-98), transfers (FAT-173), spending changes (FAT-100), changes to liabilities (FAT-101), and payments into accounts and bond top-ups (FAT-103); Phase 7 adds more types. params checked by Zod per event_type. Copied by clone_case and duplicate_scenario.';

create or replace function public.check_payment_rules()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  e    public.scenario_events;
  tgt  public.assets;
  owners integer;
begin
  select * into e from public.scenario_events where id = new.id;
  if not found or e.event_type not in ('account_payment', 'bond_top_up') then return null; end if;
  select * into tgt from public.assets where id = e.target_asset_id;
  if e.event_type = 'bond_top_up' and not exists (select 1 from public.bond_details where asset_id = tgt.id) then
    raise exception using errcode = 'check_violation',
      message = 'new row violates constraint "scenario_events_payment_kind": a top-up goes into a bond';
  end if;
  if e.event_type = 'account_payment'
     and not exists (select 1 from public.investment_details where asset_id = tgt.id and wrapper in ('isa', 'gia'))
     and not exists (select 1 from public.cash_details where asset_id = tgt.id) then
    raise exception using errcode = 'check_violation',
      message = 'new row violates constraint "scenario_events_payment_kind": a payment goes into an ISA, general investment account or cash account';
  end if;
  select count(*) into owners from public.asset_ownership where asset_id = tgt.id;
  if (e.person_id is null and owners < 2)
     or (e.person_id is not null and not exists (select 1 from public.asset_ownership where asset_id = tgt.id and person_id = e.person_id)) then
    raise exception using errcode = 'check_violation',
      message = 'new row violates constraint "scenario_events_payment_payer": the payer owns the plan, or it''s joint';
  end if;
  if tgt.scenario_id is not null and tgt.scenario_id <> e.scenario_id then
    raise exception using errcode = 'check_violation',
      message = 'new row violates constraint "scenario_events_payment_scenario": a plan a scenario created is only paid into in that scenario';
  end if;
  return null;
end;
$$;
revoke execute on function public.check_payment_rules() from public, anon, authenticated;

create constraint trigger scenario_events_payment_rules
  after insert or update on public.scenario_events
  deferrable initially deferred
  for each row execute function public.check_payment_rules();

-- ---------------------------------------------------------------------------
-- clone_case: the new columns and events; otherwise as in 20261225000000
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

    insert into public.cash_details (asset_id, case_id, account_type, interest_rate, is_cash_isa)
    select new_id, new_case.id, cd.account_type, cd.interest_rate, cd.is_cash_isa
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

    insert into public.liability_ownership (liability_id, case_id, client_id, person_id, share)
    select new_id, new_case.id, lo.client_id, lo.person_id, lo.share from public.liability_ownership lo where lo.liability_id = src_liab.id;

    insert into public.scenario_events (case_id, scenario_id, event_type, person_id, liability_id, trigger_kind, trigger_value, params, sort_order)
    select new_case.id, ns.id, e.event_type, e.person_id, new_id, e.trigger_kind, e.trigger_value, e.params, e.sort_order
    from public.scenario_events e
    join public.scenarios ns on ns.case_id = new_case.id and ns.cloned_from_scenario_id = e.scenario_id
    where e.liability_id = src_liab.id
    order by e.sort_order, e.created_at, e.id;
  end loop;

  return new_case;
end;
$$;
