-- FAT-64: db_pensions. A defined benefit (final salary or career average)
-- pension for a person in a case (design: docs/cashflow/data-model.md,
-- decision D2: a pension right, not an asset). A person can have several.
-- The engine works out the income and any tax-free cash; neither is stored.
--
-- Not yet being paid: annual_pension is the pension at normal retirement age
-- in pension_as_at's terms. It is revalued until it starts, reduced for each
-- year taken early (or increased for each year late), and tax-free cash may be
-- taken by giving up pension at the commutation factor. The start age and the
-- tax-free cash are the default choice (a scenario will be able to change
-- them, FAT-159).
-- Already being paid: annual_pension is the amount being paid at
-- pension_as_at; only the increases in payment apply.

create table public.db_pensions (
  id                        uuid primary key default gen_random_uuid(),
  owner_id                  uuid not null default auth.uid() references auth.users (id) on delete cascade,
  case_id                   uuid not null,
  client_id                 uuid not null,
  person_id                 uuid not null,
  scheme_name               text not null check (length(btrim(scheme_name)) between 1 and 200),
  annual_pension            numeric(14,2) not null check (annual_pension >= 0),
  pension_as_at             date not null,
  in_payment                boolean not null default false,
  normal_retirement_age     smallint not null check (normal_retirement_age between 50 and 75),
  start_age_years           smallint check (start_age_years between 50 and 80),
  start_age_months          smallint not null default 0 check (start_age_months between 0 and 11),
  revaluation_type          text not null default 'cpi' check (revaluation_type in ('cpi', 'rpi', 'fixed', 'none')),
  revaluation_rate          numeric(7,6) check (revaluation_rate between 0 and 0.2),
  revaluation_cap           numeric(7,6) check (revaluation_cap between 0 and 0.2),
  increase_type             text not null default 'cpi' check (increase_type in ('cpi', 'rpi', 'fixed', 'none')),
  increase_rate             numeric(7,6) check (increase_rate between 0 and 0.2),
  increase_cap              numeric(7,6) check (increase_cap between 0 and 0.2),
  early_retirement_factor   numeric(7,6) not null default 0 check (early_retirement_factor between 0 and 0.2),
  late_retirement_factor    numeric(7,6) not null default 0 check (late_retirement_factor between 0 and 0.2),
  commutation_factor        numeric(6,2) check (commutation_factor > 0 and commutation_factor <= 100),
  tax_free_cash             text not null default 'none' check (tax_free_cash in ('none', 'maximum', 'amount')),
  tax_free_cash_amount      numeric(14,2) check (tax_free_cash_amount >= 0),
  survivor_rate             numeric(7,6) check (survivor_rate between 0 and 1),
  cetv                      numeric(14,2) check (cetv >= 0),
  cetv_as_at                date,
  created_at                timestamptz not null default now(),
  updated_at                timestamptz not null default now(),
  foreign key (case_id, owner_id) references public.cases (id, owner_id) on delete cascade,
  -- the person and the case belong to the same household
  foreign key (case_id, client_id) references public.cases (id, client_id) on delete cascade,
  foreign key (person_id, client_id) references public.people (id, client_id) on delete cascade,
  -- a fixed rate goes with a fixed type only; a cap with CPI or RPI only
  constraint db_pensions_revaluation_rate check ((revaluation_type = 'fixed') = (revaluation_rate is not null)),
  constraint db_pensions_revaluation_cap check (revaluation_cap is null or revaluation_type in ('cpi', 'rpi')),
  constraint db_pensions_increase_rate check ((increase_type = 'fixed') = (increase_rate is not null)),
  constraint db_pensions_increase_cap check (increase_cap is null or increase_type in ('cpi', 'rpi')),
  -- tax-free cash needs the commutation factor; an amount needs the amount
  constraint db_pensions_tax_free_cash check (tax_free_cash = 'none' or commutation_factor is not null),
  constraint db_pensions_tax_free_cash_amount check ((tax_free_cash = 'amount') = (tax_free_cash_amount is not null)),
  -- a pension already being paid has no start or tax-free cash choice left
  constraint db_pensions_in_payment check (not in_payment or (start_age_years is null and start_age_months = 0 and tax_free_cash = 'none')),
  constraint db_pensions_cetv_as_at check ((cetv is null) = (cetv_as_at is null))
);
comment on table public.db_pensions is 'Defined benefit pensions (FAT-64). The engine works out the income and tax-free cash. Copied by clone_case.';
comment on column public.db_pensions.annual_pension is 'Not in payment: pension a year at normal retirement age, in pension_as_at''s terms. In payment: the amount being paid at pension_as_at.';
comment on column public.db_pensions.start_age_years is 'Default choice: the age it is taken (with start_age_months). null = normal retirement age.';
comment on column public.db_pensions.revaluation_cap is 'Most a year revaluation can add (e.g. 0.05). Revaluation applies until the pension starts.';
comment on column public.db_pensions.increase_cap is 'Most a year an increase in payment can add (e.g. 0.05 for LPI).';
comment on column public.db_pensions.early_retirement_factor is 'Reduction for each year taken before normal retirement age (0.04 = 4%), simple, pro rata by month.';
comment on column public.db_pensions.late_retirement_factor is 'Increase for each year taken after normal retirement age, simple, pro rata by month.';
comment on column public.db_pensions.commutation_factor is 'Tax-free cash for each £1 a year of pension given up.';
comment on column public.db_pensions.tax_free_cash is 'Default choice: none, the maximum allowed, or tax_free_cash_amount (capped at the maximum).';
comment on column public.db_pensions.survivor_rate is 'Spouse''s or dependant''s pension as a share of the member''s (used from Phase 8).';
comment on column public.db_pensions.cetv is 'Cash equivalent transfer value at cetv_as_at. Shown on the balance sheet only.';

create index db_pensions_owner_idx  on public.db_pensions (owner_id);
create index db_pensions_person_idx on public.db_pensions (person_id);
create index db_pensions_client_idx on public.db_pensions (case_id, client_id);

create trigger db_pensions_updated_at
  before update on public.db_pensions
  for each row execute function public.set_updated_at();

alter table public.db_pensions enable row level security;
revoke all on public.db_pensions from anon;
create policy db_pensions_select_own on public.db_pensions
  for select to authenticated using (owner_id = (select auth.uid()));
create policy db_pensions_insert_own on public.db_pensions
  for insert to authenticated with check (owner_id = (select auth.uid()));
create policy db_pensions_update_own on public.db_pensions
  for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy db_pensions_delete_own on public.db_pensions
  for delete to authenticated using (owner_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- clone_case also copies db_pensions (the guard test requires it). The rest
-- is unchanged from 20261206010000_state_pensions.sql.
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

  -- 7. Defined benefit pensions (FAT-64), as entered, in the order they were added.
  insert into public.db_pensions (case_id, client_id, person_id, scheme_name, annual_pension, pension_as_at, in_payment,
                                  normal_retirement_age, start_age_years, start_age_months,
                                  revaluation_type, revaluation_rate, revaluation_cap, increase_type, increase_rate, increase_cap,
                                  early_retirement_factor, late_retirement_factor, commutation_factor, tax_free_cash, tax_free_cash_amount,
                                  survivor_rate, cetv, cetv_as_at)
  select new_case.id, d.client_id, d.person_id, d.scheme_name, d.annual_pension, d.pension_as_at, d.in_payment,
         d.normal_retirement_age, d.start_age_years, d.start_age_months,
         d.revaluation_type, d.revaluation_rate, d.revaluation_cap, d.increase_type, d.increase_rate, d.increase_cap,
         d.early_retirement_factor, d.late_retirement_factor, d.commutation_factor, d.tax_free_cash, d.tax_free_cash_amount,
         d.survivor_rate, d.cetv, d.cetv_as_at
  from public.db_pensions d
  where d.case_id = src.id
  order by d.created_at, d.id;

  return new_case;
end;
$$;
