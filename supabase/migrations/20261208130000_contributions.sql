-- FAT-82: pension contributions (data-model.md, "Contributions").
--
--   contributions  one row per regular contribution into a defined contribution
--                  pension: who pays, how (the method), the employee's part and
--                  the employer's, each a % of basic salary or a £ amount.
--
-- Methods (Phase 3f; ISA, GIA and cash contributions join in Phase 4):
--   salary_sacrifice  pay given up for an employer contribution: less income tax and NI
--                     (from 6 April 2029 NI is due on more than £2,000 a year, per job)
--   net_pay           taken from pay before income tax (FA 2004 s193); NI unchanged
--   relief_at_source  paid net of basic rate tax, which the provider claims (FA 2004 s192);
--                     a £ amount is entered net or gross (employee_amount_is_net)
--   employer_only     the employer's contribution alone
--
-- A % applies to the linked employment's basic salary (not its bonus). A
-- contribution linked to an employment runs only in the years it pays
-- (decided with the user, 8 Dec 2026); an employment with contributions can't
-- be deleted until they're removed or relinked (contributions_employment_link).
-- The contributor must be the pot's owner and the employment's earner
-- (contributions_check). clone_case copies them; otherwise it's unchanged
-- from 20261208120000.

create table public.contributions (
  id                      uuid primary key default gen_random_uuid(),
  owner_id                uuid not null default auth.uid() references auth.users (id) on delete cascade,
  case_id                 uuid not null,
  client_id               uuid not null,
  person_id               uuid not null,
  asset_id                uuid not null,
  employment_income_id    uuid,
  employment_type         text not null default 'employment' check (employment_type = 'employment'),
  method                  text not null check (method in ('salary_sacrifice', 'net_pay', 'relief_at_source', 'employer_only')),
  employee_basis          text check (employee_basis in ('percent', 'amount')),
  employee_value          numeric(14,4) check (employee_value > 0),
  employee_amount_is_net  boolean not null default false,
  employer_basis          text check (employer_basis in ('percent', 'amount')),
  employer_value          numeric(14,4) check (employer_value > 0),
  frequency               text not null default 'annual' check (frequency in ('monthly', 'annual', 'one_off')),
  start_tax_year          smallint check (start_tax_year between 2000 and 2100),
  end_tax_year            smallint check (end_tax_year between 2000 and 2100),
  escalation_type         text not null default 'none' check (escalation_type in ('none', 'cpi', 'rpi', 'earnings', 'salary', 'fixed')),
  escalation_rate         numeric(9,6) check (escalation_rate between -1 and 1),
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  foreign key (case_id, owner_id) references public.cases (id, owner_id) on delete cascade,
  foreign key (case_id, client_id) references public.cases (id, client_id) on delete cascade,
  foreign key (person_id, client_id) references public.people (id, client_id) on delete cascade,
  -- into a defined contribution pension in the same case; goes with the pot
  foreign key (asset_id, case_id) references public.assets (id, case_id) on delete cascade,
  foreign key (asset_id) references public.dc_pension_details (asset_id) on delete cascade,
  constraint contributions_employment_link foreign key (employment_income_id, employment_type) references public.incomes (id, income_type),
  -- the employee's part: none for employer only, otherwise a basis and a value together
  constraint contributions_employee_part check (
    (method = 'employer_only' and employee_basis is null and employee_value is null)
    or (method <> 'employer_only' and employee_basis is not null and employee_value is not null)),
  constraint contributions_employer_part check ((employer_basis is null) = (employer_value is null)),
  constraint contributions_employer_only_needs_employer check (method <> 'employer_only' or employer_basis is not null),
  -- workplace methods, % of salary and employer money all need the employment
  constraint contributions_needs_employment check (
    employment_income_id is not null
    or (method = 'relief_at_source' and employee_basis = 'amount' and employer_basis is null)),
  constraint contributions_percent_max check (
    (employee_basis <> 'percent' or employee_value <= 1) and (employer_basis <> 'percent' or employer_value <= 1)),
  constraint contributions_net_only_ras_amount check (not employee_amount_is_net or (method = 'relief_at_source' and employee_basis = 'amount')),
  constraint contributions_years_in_order check (end_tax_year is null or start_tax_year is null or end_tax_year >= start_tax_year),
  constraint contributions_one_off_single_year check (frequency <> 'one_off' or (start_tax_year is not null and (end_tax_year is null or end_tax_year = start_tax_year))),
  constraint contributions_escalation_rate check ((escalation_type = 'fixed') = (escalation_rate is not null))
);
comment on table public.contributions is 'Regular pension contributions into a DC pension (FAT-82); ISA and other contributions from Phase 4. Copied by clone_case.';
comment on column public.contributions.employee_value is 'A share of basic salary (0.05 = 5%) or £ per frequency, by employee_basis. For relief at source a % is gross.';
comment on column public.contributions.employee_amount_is_net is 'Relief at source £ amounts only: true = what the client pays (the provider adds basic rate tax); false = what goes into the pot.';
comment on column public.contributions.employer_value is 'A share of basic salary or £ per frequency, by employer_basis. Into the pot only, never the client''s income.';
comment on column public.contributions.employment_income_id is 'The employment it comes through: it then runs only in the years that employment pays. Refuses the employment''s deletion while linked.';
comment on column public.contributions.frequency is '£ amounts only: monthly, annual or one-off (in start_tax_year). A % follows the salary.';
comment on column public.contributions.escalation_type is '£ amounts only, from the year after the case start year. A % follows the salary.';

create index contributions_owner_idx      on public.contributions (owner_id);
create index contributions_case_idx       on public.contributions (case_id, client_id);
create index contributions_asset_idx      on public.contributions (asset_id);
create index contributions_employment_idx on public.contributions (employment_income_id);

create trigger contributions_updated_at before update on public.contributions for each row execute function public.set_updated_at();

-- The contributor owns the pot, and earns the employment, in the same case.
create function public.contributions_check()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if not exists (select 1 from public.asset_ownership ao where ao.asset_id = new.asset_id and ao.person_id = new.person_id) then
    raise exception using errcode = 'check_violation',
      message = 'new row violates constraint "contributions_pot_owner": contributions go into the contributor''s own pension';
  end if;
  if new.employment_income_id is not null and not exists (
    select 1 from public.incomes i where i.id = new.employment_income_id and i.person_id = new.person_id and i.case_id = new.case_id
  ) then
    raise exception using errcode = 'check_violation',
      message = 'new row violates constraint "contributions_employment_owner": the employment must be the contributor''s, in the same case';
  end if;
  return new;
end;
$$;
create trigger contributions_check before insert or update on public.contributions for each row execute function public.contributions_check();

alter table public.contributions enable row level security;
revoke all on public.contributions from anon;
create policy contributions_select_own on public.contributions for select to authenticated using (owner_id = (select auth.uid()));
create policy contributions_insert_own on public.contributions for insert to authenticated with check (owner_id = (select auth.uid()));
create policy contributions_update_own on public.contributions for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy contributions_delete_own on public.contributions for delete to authenticated using (owner_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- clone_case copies the contributions, pointing at the copied pots and employments.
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

  -- 3. Per-person facts (FAT-48; lump sum allowances, FAT-69; MPAA trigger, FAT-70; small pots, FAT-160).
  insert into public.case_person_profiles (case_id, client_id, person_id, age_at_death,
                                            lsa_used, lsdba_used, pension_protection, protected_amount, protected_lsa, protected_lsdba,
                                            mpaa_triggered_on, small_pots_taken, section24_finance_costs_bf)
  select new_case.id, p.client_id, p.person_id, p.age_at_death,
         p.lsa_used, p.lsdba_used, p.pension_protection, p.protected_amount, p.protected_lsa, p.protected_lsdba,
         p.mpaa_triggered_on, p.small_pots_taken, p.section24_finance_costs_bf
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

  -- 9. Assets (FAT-67 DC pensions, FAT-73 cash accounts), as entered, in the order they were added,
  -- each with its owners' shares, its details and its withdrawal plans.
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

    insert into public.property_details (asset_id, case_id, property_use, purchase_price, purchase_date, purchase_costs, joint_tenancy, annual_finance_costs)
    select new_id, new_case.id, pd.property_use, pd.purchase_price, pd.purchase_date, pd.purchase_costs, pd.joint_tenancy, pd.annual_finance_costs
    from public.property_details pd where pd.asset_id = src_asset.id;

    -- its withdrawal plans (FAT-68), for the copied scenarios
    insert into public.scenario_events (case_id, scenario_id, event_type, person_id, dc_pension_id, trigger_kind, trigger_value, params, sort_order)
    select new_case.id, ns.id, e.event_type, e.person_id, new_id, e.trigger_kind, e.trigger_value, e.params, e.sort_order
    from public.scenario_events e
    join public.scenarios ns on ns.case_id = new_case.id and ns.cloned_from_scenario_id = e.scenario_id
    where e.dc_pension_id = src_asset.id;
  end loop;

  -- 10. Rental incomes' details (FAT-78): the copied income and its copied property.
  insert into public.rental_details (income_id, case_id, property_asset_id, void_months, annual_expenses, rent_a_room, gross_yield)
  select (income_map->>rd.income_id::text)::uuid, new_case.id, (asset_map->>rd.property_asset_id::text)::uuid, rd.void_months, rd.annual_expenses, rd.rent_a_room, rd.gross_yield
  from public.rental_details rd
  where rd.case_id = src.id;

  -- 11. Pension contributions (FAT-82): the copied pot, and the copied employment if linked.
  insert into public.contributions (case_id, client_id, person_id, asset_id, employment_income_id, method,
                                    employee_basis, employee_value, employee_amount_is_net, employer_basis, employer_value,
                                    frequency, start_tax_year, end_tax_year, escalation_type, escalation_rate)
  select new_case.id, c.client_id, c.person_id, (asset_map->>c.asset_id::text)::uuid, (income_map->>c.employment_income_id::text)::uuid, c.method,
         c.employee_basis, c.employee_value, c.employee_amount_is_net, c.employer_basis, c.employer_value,
         c.frequency, c.start_tax_year, c.end_tax_year, c.escalation_type, c.escalation_rate
  from public.contributions c
  where c.case_id = src.id
  order by c.created_at, c.id;

  return new_case;
end;
$$;
