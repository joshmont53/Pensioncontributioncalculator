-- FAT-173: pension transfers (Phase 3k-2). Design: docs/superpowers/specs/2026-12-10-transfers-design.md, section 2.
--
--   scenario_events      transfer: moves a plan (asset_id), all of it or an amount, into another plan (target_asset_id) of
--                        the same person, in a tax year: an existing plan or one the scenario creates (FAT-172). params
--                        {amount ('all' or > 0), exitCharge, adviserFee, feeFrom, monthsOutOfMarket, redirectContributions,
--                        blockTransfer}, checked by Zod (TransferParamsSchema). FAT-173 allows DC pension to DC pension;
--                        FAT-174 and FAT-175 widen scenario_events_transfer_kind.
--   dc_pension_details   has_guaranteed_annuity_rate: always lost on a transfer (a warning in the projection).
--
-- duplicate_scenario and clone_case copy transfers, pointing at the copied plans; either plan's deletion deletes them.

-- ---------------------------------------------------------------------------
-- scenario_events: transfers
-- ---------------------------------------------------------------------------
alter table public.scenario_events add column asset_id uuid;
alter table public.scenario_events add column target_asset_id uuid;
alter table public.scenario_events
  add constraint scenario_events_asset_fkey foreign key (asset_id, case_id) references public.assets (id, case_id) on delete cascade;
alter table public.scenario_events
  add constraint scenario_events_target_asset_fkey foreign key (target_asset_id, case_id) references public.assets (id, case_id) on delete cascade;
create index scenario_events_asset_idx on public.scenario_events (asset_id);
create index scenario_events_target_asset_idx on public.scenario_events (target_asset_id);
comment on column public.scenario_events.asset_id is 'A transfer''s source plan (FAT-173).';
comment on column public.scenario_events.target_asset_id is 'A transfer''s receiving plan (FAT-173): an existing plan or one the scenario creates.';

alter table public.scenario_events drop constraint scenario_events_event_type_check;
alter table public.scenario_events add constraint scenario_events_event_type_check
  check (event_type in ('defer_state_pension', 'take_db_pension', 'dc_drawdown', 'dc_ufpls', 'dc_tfc_only', 'dc_small_pot', 'investment_sale', 'property_sale', 'bond_withdrawal', 'investment_subscription', 'transfer'));

alter table public.scenario_events add constraint scenario_events_asset_only check (
  (asset_id is null and target_asset_id is null) or event_type = 'transfer');
alter table public.scenario_events add constraint scenario_events_transfer check (
  event_type <> 'transfer'
  or (asset_id is not null and target_asset_id is not null and asset_id <> target_asset_id
      and state_pension_id is null and db_pension_id is null and dc_pension_id is null and investment_id is null and property_id is null and bond_id is null
      and trigger_kind is not distinct from 'tax_year' and coalesce(trigger_value between 2000 and 2100, false)
      and (params->>'amount' = 'all' or (jsonb_typeof(params->'amount') = 'number' and (params->>'amount')::numeric > 0))));

comment on table public.scenario_events is 'A scenario''s decisions: pension choices (FAT-159), DC withdrawal plans (FAT-68), investment sales (FAT-89), property sales (FAT-90), bond withdrawals (FAT-93), new VCT, EIS and SEIS subscriptions (FAT-98) and transfers (FAT-173); Phase 7 adds more types. params checked by Zod per event_type. Copied by clone_case and duplicate_scenario.';

-- The rules across tables, checked at commit (a plan's details and owner are saved after its asset row).
create or replace function public.check_transfer_rules()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  e   public.scenario_events;
  src public.assets;
  tgt public.assets;
begin
  select * into e from public.scenario_events where id = new.id;
  if not found or e.event_type <> 'transfer' then return null; end if;
  select * into src from public.assets where id = e.asset_id;
  select * into tgt from public.assets where id = e.target_asset_id;

  -- FAT-173: DC pension to DC pension (FAT-174 and FAT-175 add investments, cash and bonds)
  if not exists (select 1 from public.dc_pension_details where asset_id = src.id)
     or not exists (select 1 from public.dc_pension_details where asset_id = tgt.id) then
    raise exception using errcode = 'check_violation',
      message = 'new row violates constraint "scenario_events_transfer_kind": a pension can only be transferred to another pension';
  end if;
  -- a pension belongs to one person, and can only move to another of theirs
  if (select person_id from public.asset_ownership where asset_id = src.id limit 1)
     is distinct from (select person_id from public.asset_ownership where asset_id = tgt.id limit 1) then
    raise exception using errcode = 'check_violation',
      message = 'new row violates constraint "scenario_events_transfer_pot_holder": a pension can only be transferred to another pension of the same person';
  end if;
  -- each plan is a case plan or this scenario's own (FAT-172)
  if (src.scenario_id is not null and src.scenario_id <> e.scenario_id) or (tgt.scenario_id is not null and tgt.scenario_id <> e.scenario_id) then
    raise exception using errcode = 'check_violation',
      message = 'new row violates constraint "scenario_events_transfer_scenario": a transfer can only use the case''s plans and its scenario''s own';
  end if;
  -- a block transfer keeps protections only into a new plan
  if coalesce((e.params->>'blockTransfer')::boolean, false) and tgt.scenario_id is null then
    raise exception using errcode = 'check_violation',
      message = 'new row violates constraint "scenario_events_transfer_block": a block transfer must go into a new plan in the scenario';
  end if;
  return null;
end;
$$;

create constraint trigger scenario_events_transfer_rules
  after insert or update on public.scenario_events
  deferrable initially deferred
  for each row execute function public.check_transfer_rules();

-- ---------------------------------------------------------------------------
-- dc_pension_details: a guaranteed annuity rate
-- ---------------------------------------------------------------------------
alter table public.dc_pension_details add column has_guaranteed_annuity_rate boolean not null default false;
comment on column public.dc_pension_details.has_guaranteed_annuity_rate is 'The pot has a guaranteed annuity rate (FAT-173): always lost on a transfer.';

-- ---------------------------------------------------------------------------
-- Functions: save_dc_pension (the new column), duplicate_scenario and clone_case (transfers, the new column)
-- ---------------------------------------------------------------------------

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

  insert into public.dc_pension_details (asset_id, case_id, pension_type, crystallised_value, tfc_rate, protected_pension_age, has_guaranteed_annuity_rate)
  values (saved.id, saved.case_id, coalesce(d.pension_type, 'personal'), coalesce(d.crystallised_value, 0), d.tfc_rate, d.protected_pension_age, coalesce(d.has_guaranteed_annuity_rate, false));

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
    insert into public.dc_pension_details (asset_id, case_id, pension_type, crystallised_value, tfc_rate, protected_pension_age, has_guaranteed_annuity_rate)
    select new_id, dd.case_id, dd.pension_type, dd.crystallised_value, dd.tfc_rate, dd.protected_pension_age, dd.has_guaranteed_annuity_rate from public.dc_pension_details dd where dd.asset_id = src_asset.id;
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

  -- Its decisions (FAT-159), DC withdrawal plans (FAT-68), investment sales (FAT-89), property sales (FAT-90), bond withdrawals (FAT-93) and transfers (FAT-173): the same records, same case
  insert into public.scenario_events (case_id, scenario_id, event_type, person_id, state_pension_id, db_pension_id, dc_pension_id, investment_id, property_id, bond_id, asset_id, target_asset_id, trigger_kind, trigger_value, params, sort_order)
  select e.case_id, new_scenario.id, e.event_type, e.person_id, e.state_pension_id, e.db_pension_id,
         coalesce((asset_map->>e.dc_pension_id::text)::uuid, e.dc_pension_id),
         coalesce((asset_map->>e.investment_id::text)::uuid, e.investment_id),
         e.property_id,
         coalesce((asset_map->>e.bond_id::text)::uuid, e.bond_id),
         coalesce((asset_map->>e.asset_id::text)::uuid, e.asset_id),
         coalesce((asset_map->>e.target_asset_id::text)::uuid, e.target_asset_id),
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

    insert into public.dc_pension_details (asset_id, case_id, pension_type, crystallised_value, tfc_rate, protected_pension_age, has_guaranteed_annuity_rate)
    select new_id, new_case.id, dd.pension_type, dd.crystallised_value, dd.tfc_rate, dd.protected_pension_age, dd.has_guaranteed_annuity_rate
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

  -- 11b. Transfers (FAT-173), for the copied scenarios, between the copied plans (both plans must have been copied).
  insert into public.scenario_events (case_id, scenario_id, event_type, person_id, asset_id, target_asset_id, trigger_kind, trigger_value, params, sort_order)
  select new_case.id, ns.id, e.event_type, e.person_id, (asset_map->>e.asset_id::text)::uuid, (asset_map->>e.target_asset_id::text)::uuid,
         e.trigger_kind, e.trigger_value, e.params, e.sort_order
  from public.scenario_events e
  join public.scenarios ns on ns.case_id = new_case.id and ns.cloned_from_scenario_id = e.scenario_id
  where e.case_id = src.id and e.event_type = 'transfer'
    and asset_map ? e.asset_id::text and asset_map ? e.target_asset_id::text
  order by e.sort_order, e.created_at, e.id;

  -- 12. Student loans (FAT-86), as entered.
  insert into public.student_loans (case_id, client_id, person_id, plan, balance, balance_as_at, first_repayment_tax_year, first_loan_before_cutoff)
  select new_case.id, sl.client_id, sl.person_id, sl.plan, sl.balance, sl.balance_as_at, sl.first_repayment_tax_year, sl.first_loan_before_cutoff
  from public.student_loans sl
  where sl.case_id = src.id
  order by sl.created_at, sl.id;

  return new_case;
end;
$$;
