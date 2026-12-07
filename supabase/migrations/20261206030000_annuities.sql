-- FAT-65: annuities. An annuity already being paid to a person in a case
-- (design: docs/cashflow/data-model.md, decision D2: a pension right, not an
-- asset). A person can have several. Buying an annuity in future is a
-- scenario decision (FAT-119), not a row here.
--
-- annual_amount is the amount being paid a year at amount_as_at. It rises
-- once in each tax year after amount_as_at's, by the increases. It is paid
-- for life, or to end_date for a fixed-term annuity. It is taxed in full as
-- pension income with no NI (purchased life annuities, with a tax-free
-- capital element, are not covered). The guarantee period and joint-life
-- pension are stored for Phase 8 (death).

create table public.annuities (
  id                    uuid primary key default gen_random_uuid(),
  owner_id              uuid not null default auth.uid() references auth.users (id) on delete cascade,
  case_id               uuid not null,
  client_id             uuid not null,
  person_id             uuid not null,
  provider              text not null check (length(btrim(provider)) between 1 and 200),
  annual_amount         numeric(14,2) not null check (annual_amount >= 0),
  amount_as_at          date not null,
  increase_type         text not null default 'none' check (increase_type in ('cpi', 'rpi', 'fixed', 'none')),
  increase_rate         numeric(7,6) check (increase_rate between 0 and 0.2),
  increase_cap          numeric(7,6) check (increase_cap between 0 and 0.2),
  end_date              date,
  guarantee_years       smallint check (guarantee_years between 0 and 30),
  joint_life_person_id  uuid,
  joint_life_rate       numeric(7,6) check (joint_life_rate > 0 and joint_life_rate <= 1),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  foreign key (case_id, owner_id) references public.cases (id, owner_id) on delete cascade,
  -- the people and the case belong to the same household
  foreign key (case_id, client_id) references public.cases (id, client_id) on delete cascade,
  foreign key (person_id, client_id) references public.people (id, client_id) on delete cascade,
  -- no cascade: deleting the joint-life person on their own is refused, never the annuity quietly lost
  -- (people are archived, not deleted; deleting the household removes both)
  foreign key (joint_life_person_id, client_id) references public.people (id, client_id),
  -- a fixed rate goes with a fixed type only; a cap with CPI or RPI only
  constraint annuities_increase_rate check ((increase_type = 'fixed') = (increase_rate is not null)),
  constraint annuities_increase_cap check (increase_cap is null or increase_type in ('cpi', 'rpi')),
  constraint annuities_end_date check (end_date is null or end_date > amount_as_at),
  -- a joint-life pension names someone else, with the share they get
  constraint annuities_joint_life check ((joint_life_person_id is null) = (joint_life_rate is null)),
  constraint annuities_joint_life_other check (joint_life_person_id is null or joint_life_person_id <> person_id)
);
comment on table public.annuities is 'Annuities already being paid (FAT-65). The engine works out the income. Copied by clone_case.';
comment on column public.annuities.annual_amount is 'The amount being paid a year at amount_as_at.';
comment on column public.annuities.increase_cap is 'Most a year an increase can add (e.g. 0.05 for RPI capped at 5%).';
comment on column public.annuities.end_date is 'Fixed-term annuity: the last payment date. null = for life.';
comment on column public.annuities.guarantee_years is 'Guarantee period from the start (used from Phase 8).';
comment on column public.annuities.joint_life_rate is 'Share of the annuity paid on to joint_life_person_id after a death (used from Phase 8).';

create index annuities_owner_idx  on public.annuities (owner_id);
create index annuities_person_idx on public.annuities (person_id);
create index annuities_joint_idx  on public.annuities (joint_life_person_id);
create index annuities_client_idx on public.annuities (case_id, client_id);

create trigger annuities_updated_at
  before update on public.annuities
  for each row execute function public.set_updated_at();

alter table public.annuities enable row level security;
revoke all on public.annuities from anon;
create policy annuities_select_own on public.annuities
  for select to authenticated using (owner_id = (select auth.uid()));
create policy annuities_insert_own on public.annuities
  for insert to authenticated with check (owner_id = (select auth.uid()));
create policy annuities_update_own on public.annuities
  for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy annuities_delete_own on public.annuities
  for delete to authenticated using (owner_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- clone_case also copies annuities (the guard test requires it). The rest
-- is unchanged from 20261206020000_db_pensions.sql.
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

  return new_case;
end;
$$;
