-- FAT-63: state_pensions. A person's State Pension facts for a case (design:
-- docs/cashflow/data-model.md, decision D2: a pension right, not an asset).
-- One row per person per case. The engine works out the income from it; the
-- income is never stored.
--
-- The State Pension someone gets depends on when they reached State Pension
-- age, which the app works out from date of birth:
--   * on or after 6 April 2016 (the new State Pension): a DWP forecast or the
--     amount being paid (forecast_weekly), or qualifying years to work it out
--     from. The forecast takes priority.
--   * before 6 April 2016: the basic and additional State Pension being paid
--     (basic_weekly, additional_weekly).
-- Weekly amounts are £ a week as at weekly_as_at. deferral_years is the
-- default choice (a scenario will be able to change it, FAT-159).

create table public.state_pensions (
  id                      uuid primary key default gen_random_uuid(),
  owner_id                uuid not null default auth.uid() references auth.users (id) on delete cascade,
  case_id                 uuid not null,
  client_id               uuid not null,
  person_id               uuid not null,
  forecast_weekly         numeric(8,2) check (forecast_weekly >= 0),
  basic_weekly            numeric(8,2) check (basic_weekly >= 0),
  additional_weekly       numeric(8,2) check (additional_weekly >= 0),
  weekly_as_at            date,
  qualifying_years        smallint check (qualifying_years between 0 and 60),
  qualifying_years_as_at  date,
  continue_accruing       boolean not null default false,
  deferral_years          smallint not null default 0 check (deferral_years between 0 and 20),
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  unique (case_id, person_id),
  foreign key (case_id, owner_id) references public.cases (id, owner_id) on delete cascade,
  -- the person and the case belong to the same household
  foreign key (case_id, client_id) references public.cases (id, client_id) on delete cascade,
  foreign key (person_id, client_id) references public.people (id, client_id) on delete cascade,
  -- weekly amounts always say when they applied, and a date needs an amount
  constraint state_pensions_weekly_as_at check (
    (forecast_weekly is null and basic_weekly is null and additional_weekly is null) = (weekly_as_at is null)
  ),
  constraint state_pensions_years_as_at check ((qualifying_years is null) = (qualifying_years_as_at is null)),
  -- new State Pension or pre-2016 amounts, never both
  constraint state_pensions_one_scheme check (forecast_weekly is null or (basic_weekly is null and additional_weekly is null)),
  -- something to work the pension out from
  constraint state_pensions_has_basis check (weekly_as_at is not null or qualifying_years is not null)
);
comment on table public.state_pensions is 'A person''s State Pension facts for a case (FAT-63). The engine works out the income. Copied by clone_case.';
comment on column public.state_pensions.forecast_weekly is 'New State Pension: DWP forecast or amount being paid, £ a week at weekly_as_at. Takes priority over qualifying_years.';
comment on column public.state_pensions.basic_weekly is 'Reached State Pension age before 6 April 2016: basic State Pension being paid, £ a week at weekly_as_at. Rises with the triple lock.';
comment on column public.state_pensions.additional_weekly is 'Reached State Pension age before 6 April 2016: additional State Pension (SERPS/S2P) being paid, £ a week at weekly_as_at. Rises with CPI.';
comment on column public.state_pensions.weekly_as_at is 'The date the weekly amounts applied (e.g. the forecast''s date).';
comment on column public.state_pensions.qualifying_years is 'National Insurance qualifying years counted to qualifying_years_as_at. Used when there is no forecast.';
comment on column public.state_pensions.qualifying_years_as_at is 'The date the qualifying years were counted to; tax years from this one on are added from modelled earnings.';
comment on column public.state_pensions.continue_accruing is 'Gets NI credits or pays voluntary contributions: a qualifying year every year until State Pension age.';
comment on column public.state_pensions.deferral_years is 'Default choice: years after State Pension age before the pension is claimed.';

create index state_pensions_owner_idx  on public.state_pensions (owner_id);
create index state_pensions_person_idx on public.state_pensions (person_id);
create index state_pensions_client_idx on public.state_pensions (case_id, client_id);

create trigger state_pensions_updated_at
  before update on public.state_pensions
  for each row execute function public.set_updated_at();

alter table public.state_pensions enable row level security;
revoke all on public.state_pensions from anon;
create policy state_pensions_select_own on public.state_pensions
  for select to authenticated using (owner_id = (select auth.uid()));
create policy state_pensions_insert_own on public.state_pensions
  for insert to authenticated with check (owner_id = (select auth.uid()));
create policy state_pensions_update_own on public.state_pensions
  for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy state_pensions_delete_own on public.state_pensions
  for delete to authenticated using (owner_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- clone_case also copies state_pensions (the guard test requires it). The rest
-- is unchanged from 20261205030000_clone_case_keep_uprate_by.sql.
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

  return new_case;
end;
$$;
