-- FAT-199 (Phase 7): a planned retirement age for each person, per scenario, and incomes that end "at retirement".
--
--   - scenario_retirement_ages: a person's retirement age in one scenario. The base scenario's row is the default;
--     another scenario without a row of its own uses the base scenario's. No row in either: no retirement age.
--   - incomes.end_at_retirement: the income's last tax year is worked out by the engine, in each scenario, from the
--     person's retirement age there (the tax year before the first one they're that age on 6 April), instead of
--     end_tax_year.
-- duplicate_scenario and clone_case copy a scenario's ages (a trigger on the new scenario, as people belong to the
-- household, so their ids don't change); clone_case copies end_at_retirement; save_income saves it.

-- ---------------------------------------------------------------------------
-- incomes.end_at_retirement
-- ---------------------------------------------------------------------------
alter table public.incomes
  add column end_at_retirement boolean not null default false,
  -- a recurring income with a recipient: not rental (split by its owners), not money received, never with an end year too
  add constraint incomes_end_at_retirement check (
    not end_at_retirement
    or (end_tax_year is null and frequency <> 'one_off' and person_id is not null
        and income_type not in ('rental', 'gift_received', 'inheritance_received', 'protection_payout'))
  );
comment on column public.incomes.end_at_retirement is 'Ends at the person''s retirement age in each scenario (FAT-199): the last tax year is the one before the first they''re that age on 6 April. end_tax_year is null.';

-- ---------------------------------------------------------------------------
-- scenario_retirement_ages
-- ---------------------------------------------------------------------------
create table public.scenario_retirement_ages (
  owner_id        uuid not null default auth.uid() references auth.users (id) on delete cascade,
  case_id         uuid not null,
  client_id       uuid not null,
  scenario_id     uuid not null,
  person_id       uuid not null,
  retirement_age  smallint not null check (retirement_age between 16 and 100),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  primary key (scenario_id, person_id),
  foreign key (case_id, owner_id) references public.cases (id, owner_id) on delete cascade,
  -- the scenario and the person belong to the case's household; deleting either removes the age
  foreign key (case_id, client_id) references public.cases (id, client_id) on delete cascade,
  foreign key (scenario_id, case_id) references public.scenarios (id, case_id) on delete cascade,
  foreign key (person_id, client_id) references public.people (id, client_id) on delete cascade
);
comment on table public.scenario_retirement_ages is 'A person''s planned retirement age in a scenario (FAT-199). The base scenario''s is the default for the others.';
comment on column public.scenario_retirement_ages.retirement_age is 'Whole years, taken on 6 April like other ages.';

create index scenario_retirement_ages_owner_idx    on public.scenario_retirement_ages (owner_id);
create index scenario_retirement_ages_case_idx     on public.scenario_retirement_ages (case_id, client_id);
create index scenario_retirement_ages_scenario_idx on public.scenario_retirement_ages (scenario_id, case_id);
create index scenario_retirement_ages_person_idx   on public.scenario_retirement_ages (person_id, client_id);

create trigger scenario_retirement_ages_updated_at
  before update on public.scenario_retirement_ages
  for each row execute function public.set_updated_at();

alter table public.scenario_retirement_ages enable row level security;
revoke all on public.scenario_retirement_ages from anon;
create policy scenario_retirement_ages_select_own on public.scenario_retirement_ages
  for select to authenticated using (owner_id = (select auth.uid()));
create policy scenario_retirement_ages_insert_own on public.scenario_retirement_ages
  for insert to authenticated with check (owner_id = (select auth.uid()));
create policy scenario_retirement_ages_update_own on public.scenario_retirement_ages
  for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy scenario_retirement_ages_delete_own on public.scenario_retirement_ages
  for delete to authenticated using (owner_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- set_retirement_age: set a person's age in a scenario, or (null) remove it
-- ---------------------------------------------------------------------------
create or replace function public.set_retirement_age(p_scenario_id uuid, p_person_id uuid, p_age smallint)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  s public.scenarios;
  c public.cases;
begin
  select * into s from public.scenarios where id = p_scenario_id;
  if not found then
    raise exception using errcode = 'no_data_found', message = 'Scenario not found.';
  end if;
  select * into c from public.cases where id = s.case_id;
  if p_age is null then
    delete from public.scenario_retirement_ages where scenario_id = s.id and person_id = p_person_id;
  else
    insert into public.scenario_retirement_ages (case_id, client_id, scenario_id, person_id, retirement_age)
    values (s.case_id, c.client_id, s.id, p_person_id, p_age)
    on conflict (scenario_id, person_id) do update set retirement_age = excluded.retirement_age;
  end if;
end;
$$;
revoke execute on function public.set_retirement_age(uuid, uuid, smallint) from public, anon;
grant execute on function public.set_retirement_age(uuid, uuid, smallint) to authenticated;

-- ---------------------------------------------------------------------------
-- a copied scenario (duplicate_scenario, clone_case) starts with its source's ages
-- ---------------------------------------------------------------------------
create or replace function public.copy_retirement_ages()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.cloned_from_scenario_id is null then
    return new;
  end if;
  insert into public.scenario_retirement_ages (case_id, client_id, scenario_id, person_id, retirement_age)
  select new.case_id, c.client_id, new.id, r.person_id, r.retirement_age
  from public.scenario_retirement_ages r
  join public.cases c on c.id = new.case_id and c.client_id = r.client_id
  where r.scenario_id = new.cloned_from_scenario_id;
  return new;
end;
$$;
revoke execute on function public.copy_retirement_ages() from public, anon, authenticated;

create trigger scenarios_copy_retirement_ages
  after insert on public.scenarios
  for each row execute function public.copy_retirement_ages();

-- ---------------------------------------------------------------------------
-- save_income: end_at_retirement. The rest is unchanged
-- ---------------------------------------------------------------------------
create or replace function public.save_income(p_id uuid, p_income jsonb, p_details jsonb default null)
returns public.incomes
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v   public.incomes;
  inc public.incomes;
begin
  v := jsonb_populate_record(null::public.incomes, p_income);

  if p_id is null then
    insert into public.incomes (case_id, client_id, person_id, income_type, description, amount, frequency,
                                start_tax_year, end_tax_year, end_at_retirement, escalation_type, escalation_rate, certainty)
    values (v.case_id, v.client_id, v.person_id, v.income_type, v.description, v.amount, v.frequency,
            v.start_tax_year, v.end_tax_year, coalesce(v.end_at_retirement, false), v.escalation_type, v.escalation_rate, coalesce(v.certainty, 'confirmed'))
    returning * into inc;
  else
    -- details go first, so a change of type isn't blocked by the old type's row
    delete from public.employment_details where income_id = p_id;
    delete from public.self_employment_details where income_id = p_id;
    delete from public.rental_details where income_id = p_id;
    update public.incomes set
      person_id = v.person_id, income_type = v.income_type, description = v.description, amount = v.amount,
      frequency = v.frequency, start_tax_year = v.start_tax_year, end_tax_year = v.end_tax_year, end_at_retirement = coalesce(v.end_at_retirement, false),
      escalation_type = v.escalation_type, escalation_rate = v.escalation_rate, certainty = coalesce(v.certainty, 'confirmed')
    where id = p_id
    returning * into inc;
    if not found then
      raise exception using errcode = 'no_data_found', message = 'Income not found.';
    end if;
  end if;

  if p_details is not null and jsonb_typeof(p_details) = 'object' then
    if inc.income_type = 'employment' then
      insert into public.employment_details (income_id, bonus_amount, is_director)
      values (inc.id, coalesce((p_details->>'bonus_amount')::numeric, 0), coalesce((p_details->>'is_director')::boolean, false));
    elsif inc.income_type = 'self_employment' then
      insert into public.self_employment_details (income_id, uses_trading_allowance)
      values (inc.id, coalesce((p_details->>'uses_trading_allowance')::boolean, false));
    elsif inc.income_type = 'rental' then
      insert into public.rental_details (income_id, case_id, property_asset_id, void_months, annual_expenses, rent_a_room, gross_yield)
      values (inc.id, inc.case_id, (p_details->>'property_asset_id')::uuid, (p_details->>'void_months')::numeric,
              coalesce((p_details->>'annual_expenses')::numeric, 0), coalesce((p_details->>'rent_a_room')::boolean, false),
              (p_details->>'gross_yield')::numeric);
    else
      raise exception using errcode = 'check_violation', message = 'This type of income has no details.';
    end if;
  end if;

  return inc;
end;
$$;


-- ---------------------------------------------------------------------------
-- clone_case: end_at_retirement. The rest is unchanged (the scenarios' ages come with the trigger above)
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
                                start_tax_year, end_tax_year, end_at_retirement, escalation_type, escalation_rate, certainty)
    values (new_case.id, i.client_id, i.person_id, i.income_type, i.description, i.amount, i.frequency,
            i.start_tax_year, i.end_tax_year, i.end_at_retirement, i.escalation_type, i.escalation_rate, i.certainty)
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

    insert into public.cash_details (asset_id, case_id, account_type, interest_rate, is_cash_isa, is_premium_bonds, keep_at_least, end_date)
    select new_id, new_case.id, cd.account_type, cd.interest_rate, cd.is_cash_isa, cd.is_premium_bonds, cd.keep_at_least, cd.end_date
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

  -- Shortfall funding (FAT-113): each copied scenario's plan choices and custom order, on the copied plans
  insert into public.scenario_funding_plans (case_id, scenario_id, asset_id, excluded, put_back, keep_at_least)
  select new_case.id, ns.id, (asset_map->>f.asset_id::text)::uuid, f.excluded, f.put_back, f.keep_at_least
  from public.scenario_funding_plans f
  join public.scenarios ns on ns.case_id = new_case.id and ns.cloned_from_scenario_id = f.scenario_id
  where f.case_id = src.id and asset_map ? f.asset_id::text;
  insert into public.scenario_funding_order (case_id, scenario_id, position, asset_id, draw_limit)
  select new_case.id, ns.id, f.position, (asset_map->>f.asset_id::text)::uuid, f.draw_limit
  from public.scenario_funding_order f
  join public.scenarios ns on ns.case_id = new_case.id and ns.cloned_from_scenario_id = f.scenario_id
  where f.case_id = src.id and asset_map ? f.asset_id::text;

  return new_case;
end;
$$;
