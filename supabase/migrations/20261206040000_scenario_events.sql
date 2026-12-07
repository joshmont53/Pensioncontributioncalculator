-- FAT-159: scenario_events, brought forward from Phase 7 (design:
-- docs/cashflow/data-model.md section 4.6). A scenario's decisions. For now
-- only the pension choices: a pension record holds the facts and a default
-- choice, and a scenario other than the base can make a different one.
--
--   defer_state_pension  params {"deferralYears": n}               state_pension_id
--   take_db_pension      params {"startAgeYears": n | null,       db_pension_id
--                                "startAgeMonths": n,
--                                "taxFreeCash": "none" | "maximum" | "amount",
--                                "taxFreeCashAmount": n | null}
--
-- params is checked by a strict Zod schema per event type (packages/core
-- schemas/scenarioEvents.ts) on save and when the engine reads it; anything
-- another table joins to is a real column with a real foreign key. The
-- trigger (an age or a tax year) is for Phase 7's timed events; a pension
-- choice has none. At most one choice per pension per scenario. The base
-- scenario always uses the records' defaults: the engine ignores any choices
-- a scenario has while it is the base.

-- so a choice's scenario and pension can be tied to its case
alter table public.scenarios      add constraint scenarios_id_case_key      unique (id, case_id);
alter table public.state_pensions add constraint state_pensions_id_case_key unique (id, case_id);
alter table public.db_pensions    add constraint db_pensions_id_case_key    unique (id, case_id);

create table public.scenario_events (
  id                uuid primary key default gen_random_uuid(),
  owner_id          uuid not null default auth.uid() references auth.users (id) on delete cascade,
  case_id           uuid not null,
  scenario_id       uuid not null,
  event_type        text not null check (event_type in ('defer_state_pension', 'take_db_pension')),
  person_id         uuid references public.people (id) on delete cascade,
  state_pension_id  uuid,
  db_pension_id     uuid,
  trigger_kind      text check (trigger_kind in ('age', 'tax_year')),
  trigger_value     smallint,
  params            jsonb not null default '{}'::jsonb check (jsonb_typeof(params) = 'object'),
  sort_order        smallint not null default 0,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  foreign key (case_id, owner_id) references public.cases (id, owner_id) on delete cascade,
  -- the scenario and the pension belong to the event's case; deleting either removes the choice
  foreign key (scenario_id, case_id) references public.scenarios (id, case_id) on delete cascade,
  foreign key (state_pension_id, case_id) references public.state_pensions (id, case_id) on delete cascade,
  foreign key (db_pension_id, case_id) references public.db_pensions (id, case_id) on delete cascade,
  constraint scenario_events_trigger check ((trigger_kind is null) = (trigger_value is null)),
  -- each pension choice names its record, and only that
  constraint scenario_events_defer_state_pension check (
    event_type <> 'defer_state_pension' or (state_pension_id is not null and db_pension_id is null and trigger_kind is null)),
  constraint scenario_events_take_db_pension check (
    event_type <> 'take_db_pension' or (db_pension_id is not null and state_pension_id is null and trigger_kind is null)),
  -- one choice per pension per scenario
  constraint scenario_events_one_state_pension_choice unique (scenario_id, state_pension_id),
  constraint scenario_events_one_db_pension_choice unique (scenario_id, db_pension_id)
);
comment on table public.scenario_events is 'A scenario''s decisions (FAT-159; Phase 7 adds more types). params checked by Zod per event_type. Copied by clone_case and duplicate_scenario.';
comment on column public.scenario_events.params is 'Type-specific parameters, checked by a strict Zod schema per event_type.';
comment on column public.scenario_events.trigger_kind is 'When a timed event happens: at an age or in a tax year (Phase 7). null for choices about a record.';

create index scenario_events_owner_idx    on public.scenario_events (owner_id);
create index scenario_events_case_idx     on public.scenario_events (case_id);
create index scenario_events_scenario_idx on public.scenario_events (scenario_id, case_id);
create index scenario_events_sp_idx       on public.scenario_events (state_pension_id, case_id);
create index scenario_events_db_idx       on public.scenario_events (db_pension_id, case_id);
create index scenario_events_person_idx   on public.scenario_events (person_id);

create trigger scenario_events_updated_at
  before update on public.scenario_events
  for each row execute function public.set_updated_at();

alter table public.scenario_events enable row level security;
revoke all on public.scenario_events from anon;
create policy scenario_events_select_own on public.scenario_events
  for select to authenticated using (owner_id = (select auth.uid()));
create policy scenario_events_insert_own on public.scenario_events
  for insert to authenticated with check (owner_id = (select auth.uid()));
create policy scenario_events_update_own on public.scenario_events
  for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy scenario_events_delete_own on public.scenario_events
  for delete to authenticated using (owner_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- duplicate_scenario also copies the scenario's events. The rest is unchanged
-- from 20261205010000_uprating_rules.sql.
-- ---------------------------------------------------------------------------
create or replace function public.duplicate_scenario(p_source_scenario_id uuid, p_name text)
returns public.scenarios
language plpgsql
security invoker
set search_path = ''
as $$
declare
  src          public.scenarios;
  new_scenario public.scenarios;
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

  -- Its decisions (FAT-159): the same pensions, same case
  insert into public.scenario_events (case_id, scenario_id, event_type, person_id, state_pension_id, db_pension_id, trigger_kind, trigger_value, params, sort_order)
  select e.case_id, new_scenario.id, e.event_type, e.person_id, e.state_pension_id, e.db_pension_id, e.trigger_kind, e.trigger_value, e.params, e.sort_order
  from public.scenario_events e
  where e.scenario_id = src.id;

  return new_scenario;
end;
$$;

-- ---------------------------------------------------------------------------
-- clone_case also copies scenario_events, pointing them at the copied
-- scenarios and pensions. The rest is unchanged from 20261206030000_annuities.sql
-- (step 7 now copies schemes one at a time, to know each copy's id).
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
  d        public.db_pensions;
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
  for d in select * from public.db_pensions where case_id = src.id order by created_at, id loop
    insert into public.db_pensions (case_id, client_id, person_id, scheme_name, annual_pension, pension_as_at, in_payment,
                                    normal_retirement_age, start_age_years, start_age_months,
                                    revaluation_type, revaluation_rate, revaluation_cap, increase_type, increase_rate, increase_cap,
                                    early_retirement_factor, late_retirement_factor, commutation_factor, tax_free_cash, tax_free_cash_amount,
                                    survivor_rate, cetv, cetv_as_at)
    values (new_case.id, d.client_id, d.person_id, d.scheme_name, d.annual_pension, d.pension_as_at, d.in_payment,
            d.normal_retirement_age, d.start_age_years, d.start_age_months,
            d.revaluation_type, d.revaluation_rate, d.revaluation_cap, d.increase_type, d.increase_rate, d.increase_cap,
            d.early_retirement_factor, d.late_retirement_factor, d.commutation_factor, d.tax_free_cash, d.tax_free_cash_amount,
            d.survivor_rate, d.cetv, d.cetv_as_at)
    returning id into new_id;

    insert into public.scenario_events (case_id, scenario_id, event_type, person_id, db_pension_id, trigger_kind, trigger_value, params, sort_order)
    select new_case.id, ns.id, e.event_type, e.person_id, new_id, e.trigger_kind, e.trigger_value, e.params, e.sort_order
    from public.scenario_events e
    join public.scenarios ns on ns.case_id = new_case.id and ns.cloned_from_scenario_id = e.scenario_id
    where e.db_pension_id = d.id;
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

  return new_case;
end;
$$;
