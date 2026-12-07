-- FAT-67: defined contribution pensions. A DC pot belonging to a person in a
-- case (design: docs/cashflow/data-model.md). A person can have several.
--
-- Facts only: fund_value at value_as_at, of which crystallised_value is
-- already crystallised (in drawdown); the rest is uncrystallised. The value
-- entered is taken as the fund at the start of the case's first tax year.
-- Growth is the pensions return setting (economic.pensionReturn) unless the
-- pot has its own growth_rate; annual_charge (a share of the fund) is taken
-- off after growth. protected_pension_age replaces the normal minimum pension
-- age for this pot. When and how money is taken out (drawdown, UFPLS, tax-free
-- cash) is a scenario decision (FAT-68), not stored here. Contributions are
-- added in Phase 3f.

create table public.dc_pensions (
  id                     uuid primary key default gen_random_uuid(),
  owner_id               uuid not null default auth.uid() references auth.users (id) on delete cascade,
  case_id                uuid not null,
  client_id              uuid not null,
  person_id              uuid not null,
  provider               text not null check (length(btrim(provider)) between 1 and 200),
  fund_value             numeric(14,2) not null check (fund_value >= 0),
  value_as_at            date not null,
  crystallised_value     numeric(14,2) not null default 0 check (crystallised_value >= 0),
  growth_rate            numeric(7,6) check (growth_rate between -0.2 and 0.2),
  annual_charge          numeric(7,6) check (annual_charge between 0 and 0.1),
  protected_pension_age  smallint check (protected_pension_age between 40 and 60),
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  foreign key (case_id, owner_id) references public.cases (id, owner_id) on delete cascade,
  -- the person and the case belong to the same household
  foreign key (case_id, client_id) references public.cases (id, client_id) on delete cascade,
  foreign key (person_id, client_id) references public.people (id, client_id) on delete cascade,
  constraint dc_pensions_crystallised check (crystallised_value <= fund_value)
);
comment on table public.dc_pensions is 'Defined contribution pensions (FAT-67). The engine projects the fund. Copied by clone_case.';
comment on column public.dc_pensions.fund_value is 'The whole fund at value_as_at, crystallised and uncrystallised.';
comment on column public.dc_pensions.crystallised_value is 'The part of fund_value already crystallised (in drawdown).';
comment on column public.dc_pensions.growth_rate is 'The pot''s own growth a year before charges; null = the economic.pensionReturn setting.';
comment on column public.dc_pensions.annual_charge is 'Charges a year, as a share of the fund after growth; null = none.';
comment on column public.dc_pensions.protected_pension_age is 'A protected pension age for this pot; null = the normal minimum pension age.';

create index dc_pensions_owner_idx  on public.dc_pensions (owner_id);
create index dc_pensions_person_idx on public.dc_pensions (person_id);
create index dc_pensions_client_idx on public.dc_pensions (case_id, client_id);

create trigger dc_pensions_updated_at
  before update on public.dc_pensions
  for each row execute function public.set_updated_at();

alter table public.dc_pensions enable row level security;
revoke all on public.dc_pensions from anon;
create policy dc_pensions_select_own on public.dc_pensions
  for select to authenticated using (owner_id = (select auth.uid()));
create policy dc_pensions_insert_own on public.dc_pensions
  for insert to authenticated with check (owner_id = (select auth.uid()));
create policy dc_pensions_update_own on public.dc_pensions
  for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy dc_pensions_delete_own on public.dc_pensions
  for delete to authenticated using (owner_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- clone_case also copies DC pensions (step 9; the guard test requires it).
-- The rest is unchanged from 20261206041000_clone_case_scheme_variable.sql.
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
  new_id   uuid;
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

  -- 3. Per-person facts (FAT-48).
  insert into public.case_person_profiles (case_id, client_id, person_id, age_at_death)
  select new_case.id, p.client_id, p.person_id, p.age_at_death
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

  -- 9. Defined contribution pensions (FAT-67), as entered, in the order they were added.
  insert into public.dc_pensions (case_id, client_id, person_id, provider, fund_value, value_as_at, crystallised_value,
                                  growth_rate, annual_charge, protected_pension_age)
  select new_case.id, p.client_id, p.person_id, p.provider, p.fund_value, p.value_as_at, p.crystallised_value,
         p.growth_rate, p.annual_charge, p.protected_pension_age
  from public.dc_pensions p
  where p.case_id = src.id
  order by p.created_at, p.id;

  return new_case;
end;
$$;
