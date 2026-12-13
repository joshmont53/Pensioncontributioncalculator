-- FAT-104: protection policies and their premiums (data-model.md, "Protection"; Phase 4). Design and rulings:
-- docs/superpowers/plans/2026-12-13-protection.md.
--
--   protection_policies  one row per policy: life cover (level, decreasing or whole of life), family income benefit,
--                        critical illness or income protection; the cover or benefit, the term, the premium and its basis,
--                        trust and where the payout goes, and an optional job it's through (premiums stop when it ends).
--   policy_lives         whose life: one person, or the first two clients for a joint policy.
--   scenario_events      protection_change, with policy_id: stop paying or take out, from a tax year. params {change}.
--
-- The premiums are worked out by the engine (protection/premiums.ts) and never stored. Payouts are Phase 8.
-- save_protection_policy writes a policy and its lives in one transaction. clone_case and duplicate_scenario copy them.

create table public.protection_policies (
  id                       uuid primary key default gen_random_uuid(),
  owner_id                 uuid not null default auth.uid() references auth.users (id) on delete cascade,
  case_id                  uuid not null,
  client_id                uuid not null,
  policy_type              text not null check (policy_type in ('life', 'family_income_benefit', 'critical_illness', 'income_protection')),
  life_kind                text check (life_kind in ('level_term', 'decreasing_term', 'whole_of_life')),
  basis                    text not null check (basis in ('single', 'joint_first', 'joint_second')),
  cover_amount             numeric(14,2) check (cover_amount > 0),
  salary_multiple          numeric(6,2) check (salary_multiple > 0 and salary_multiple <= 50),
  cover_falls_with         text check (cover_falls_with in ('mortgage', 'rate')),
  falls_with_liability_id  uuid,
  cover_fall_rate          numeric(7,5) check (cover_fall_rate between 0 and 1),
  cover_shape              text check (cover_shape in ('level', 'decreasing')),
  start_date               date,
  end_date                 date,
  end_age                  smallint check (end_age between 18 and 100),
  benefit_amount           numeric(14,2) check (benefit_amount > 0),
  benefit_increase         text check (benefit_increase in ('level', 'rpi', 'rate')),
  benefit_increase_rate    numeric(7,5) check (benefit_increase_rate between 0 and 1),
  waiting_weeks            smallint check (waiting_weeks in (4, 8, 13, 26, 52)),
  benefit_period           text check (benefit_period in ('to_age', 'one_year', 'two_years')),
  own_occupation           boolean,
  children_cover           boolean,
  premium_amount           numeric(14,2) not null check (premium_amount > 0),
  premium_frequency        text not null check (premium_frequency in ('monthly', 'annual')),
  premium_basis            text not null check (premium_basis in ('guaranteed', 'reviewable', 'indexed')),
  in_trust                 boolean,
  payout_to                text check (payout_to in ('clear_mortgage', 'survivor_cash', 'outside_household')),
  employment_income_id     uuid,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  foreign key (case_id, owner_id) references public.cases (id, owner_id) on delete cascade,
  foreign key (case_id, client_id) references public.cases (id, client_id) on delete cascade,
  foreign key (falls_with_liability_id, case_id) references public.liabilities (id, case_id) on delete set null (falls_with_liability_id),
  foreign key (employment_income_id, case_id) references public.incomes (id, case_id) on delete set null (employment_income_id),
  constraint protection_policies_id_case_key unique (id, case_id),
  constraint protection_policies_dates check (end_date is null or start_date is null or end_date > start_date),
  constraint protection_policies_life check (
    case when policy_type = 'life'
      then life_kind is not null and (cover_amount is not null or salary_multiple is not null) and in_trust is not null and payout_to is not null
           and (life_kind = 'whole_of_life') = (end_date is null)
           and (life_kind = 'decreasing_term') = (cover_falls_with is not null)
      else life_kind is null and salary_multiple is null and cover_falls_with is null and start_date is null and payout_to is null end),
  constraint protection_policies_falls check (
    (cover_falls_with is distinct from 'rate' or cover_fall_rate is not null) and (cover_falls_with = 'rate' or cover_fall_rate is null)
    and (cover_falls_with = 'mortgage' or falls_with_liability_id is null)),
  constraint protection_policies_fib check (
    policy_type <> 'family_income_benefit'
    or (benefit_amount is not null and benefit_increase is not null and end_date is not null and in_trust is not null and basis <> 'joint_second'
        and cover_amount is null and cover_shape is null)),
  constraint protection_policies_ci check (
    case when policy_type = 'critical_illness'
      then cover_amount is not null and cover_shape is not null and end_date is not null and basis <> 'joint_second' and in_trust is null
      else cover_shape is null and children_cover is null end),
  constraint protection_policies_ip check (
    case when policy_type = 'income_protection'
      then benefit_amount is not null and waiting_weeks is not null and benefit_period is not null and end_age is not null
           and benefit_increase is not null and basis = 'single' and cover_amount is null and end_date is null and in_trust is null
      else waiting_weeks is null and benefit_period is null and end_age is null and own_occupation is null end),
  constraint protection_policies_benefit check (
    (policy_type in ('family_income_benefit', 'income_protection') or (benefit_amount is null and benefit_increase is null))
    and (benefit_increase is distinct from 'rate' or benefit_increase_rate is not null) and (benefit_increase = 'rate' or benefit_increase_rate is null)),
  constraint protection_policies_multiple check (salary_multiple is null or employment_income_id is not null)
);
comment on table public.protection_policies is 'Protection policies (FAT-104): life cover, family income benefit, critical illness and income protection. Lives in policy_lives; scenario changes are protection_change events. Premiums are paid from the payers'' cash reserves while in force; payouts are Phase 8. Copied by clone_case.';
comment on column public.protection_policies.basis is 'single (one person in policy_lives), joint_first (pays on the first death or claim) or joint_second (life cover: pays on the second death).';
comment on column public.protection_policies.end_date is 'When it ends (life term and critical illness), or family income benefit''s paid-until date. Premiums stop the month before.';
comment on column public.protection_policies.end_age is 'Income protection: the age the benefit stops (to_age), or the policy ends (one_year, two_years). Premiums stop then.';
comment on column public.protection_policies.premium_basis is 'guaranteed and reviewable stay as entered; indexed rises each year with RPI.';
comment on column public.protection_policies.employment_income_id is 'The job it''s through, optional: premiums stop when the job ends. Life cover can then be a salary multiple.';

create table public.policy_lives (
  policy_id   uuid not null,
  person_id   uuid not null,
  owner_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  case_id     uuid not null,
  client_id   uuid not null,
  created_at  timestamptz not null default now(),
  primary key (policy_id, person_id),
  foreign key (policy_id, case_id) references public.protection_policies (id, case_id) on delete cascade,
  foreign key (case_id, client_id) references public.cases (id, client_id) on delete cascade,
  foreign key (person_id, client_id) references public.people (id, client_id)
);
comment on table public.policy_lives is 'Whose life a protection policy covers (FAT-104): one person, or two for a joint policy. They pay the premium.';

create index protection_policies_owner_idx on public.protection_policies (owner_id);
create index protection_policies_case_idx on public.protection_policies (case_id, client_id);
create index protection_policies_liability_idx on public.protection_policies (falls_with_liability_id);
create index protection_policies_income_idx on public.protection_policies (employment_income_id);
create index policy_lives_owner_idx on public.policy_lives (owner_id);
create index policy_lives_case_idx on public.policy_lives (policy_id, case_id);
create index policy_lives_person_idx on public.policy_lives (person_id, client_id);

create trigger protection_policies_updated_at before update on public.protection_policies for each row execute function public.set_updated_at();

alter table public.protection_policies enable row level security;
alter table public.policy_lives enable row level security;
revoke all on public.protection_policies from anon;
revoke all on public.policy_lives from anon;
create policy protection_policies_select_own on public.protection_policies for select to authenticated using (owner_id = (select auth.uid()));
create policy protection_policies_insert_own on public.protection_policies for insert to authenticated with check (owner_id = (select auth.uid()));
create policy protection_policies_update_own on public.protection_policies for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy protection_policies_delete_own on public.protection_policies for delete to authenticated using (owner_id = (select auth.uid()));
create policy policy_lives_select_own on public.policy_lives for select to authenticated using (owner_id = (select auth.uid()));
create policy policy_lives_insert_own on public.policy_lives for insert to authenticated with check (owner_id = (select auth.uid()));
create policy policy_lives_update_own on public.policy_lives for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy policy_lives_delete_own on public.policy_lives for delete to authenticated using (owner_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- scenario_events: changes to a protection policy
-- ---------------------------------------------------------------------------
alter table public.scenario_events add column policy_id uuid;
alter table public.scenario_events
  add constraint scenario_events_policy_fkey foreign key (policy_id, case_id) references public.protection_policies (id, case_id) on delete cascade;
create index scenario_events_policy_idx on public.scenario_events (policy_id);
comment on column public.scenario_events.policy_id is 'The protection policy a protection_change changes (FAT-104).';

alter table public.scenario_events drop constraint scenario_events_event_type_check;
alter table public.scenario_events add constraint scenario_events_event_type_check
  check (event_type in ('defer_state_pension', 'take_db_pension', 'dc_drawdown', 'dc_ufpls', 'dc_tfc_only', 'dc_small_pot', 'investment_sale', 'property_sale', 'bond_withdrawal', 'investment_subscription', 'transfer', 'spending_change', 'liability_change', 'account_payment', 'bond_top_up', 'protection_change'));
alter table public.scenario_events add constraint scenario_events_policy_only check (policy_id is null or event_type = 'protection_change');
alter table public.scenario_events add constraint scenario_events_protection_change check (
  event_type <> 'protection_change'
  or (policy_id is not null
      and state_pension_id is null and db_pension_id is null and dc_pension_id is null and investment_id is null and property_id is null and bond_id is null
      and asset_id is null and target_asset_id is null and outgoing_id is null and liability_id is null
      and trigger_kind is not distinct from 'tax_year' and coalesce(trigger_value between 2000 and 2100, false)
      and params->>'change' in ('stop_paying', 'take_out')));

comment on table public.scenario_events is 'A scenario''s decisions: pension choices (FAT-159), DC withdrawal plans (FAT-68), investment sales (FAT-89), property sales (FAT-90), bond withdrawals (FAT-93), new VCT, EIS and SEIS subscriptions (FAT-98), transfers (FAT-173), spending changes (FAT-100), changes to liabilities (FAT-101), payments into accounts and bond top-ups (FAT-103) and changes to protection policies (FAT-104); Phase 7 adds more types. params checked by Zod per event_type. Copied by clone_case and duplicate_scenario.';

-- ---------------------------------------------------------------------------
-- save_protection_policy: a policy and its lives, in one transaction (every field is saved).
-- p_lives: [person_id, ...]: one for a single life, two for a joint policy.
-- ---------------------------------------------------------------------------
create or replace function public.save_protection_policy(p_id uuid, p_policy jsonb, p_lives jsonb)
returns public.protection_policies
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v     public.protection_policies;
  saved public.protection_policies;
  n     integer;
begin
  v := jsonb_populate_record(null::public.protection_policies, p_policy);
  n := 0;
  if jsonb_typeof(p_lives) = 'array' then
    n := jsonb_array_length(p_lives);
  end if;
  if (v.basis = 'single' and n <> 1) or (v.basis <> 'single' and n <> 2)
     or (select count(distinct x) from jsonb_array_elements_text(p_lives) x) <> n then
    raise exception using errcode = 'check_violation',
      message = 'new row violates constraint "policy_lives_count": a single-life policy covers one person, a joint policy two';
  end if;

  if p_id is null then
    insert into public.protection_policies (case_id, client_id, policy_type, life_kind, basis, cover_amount, salary_multiple, cover_falls_with,
                                            falls_with_liability_id, cover_fall_rate, cover_shape, start_date, end_date, end_age, benefit_amount,
                                            benefit_increase, benefit_increase_rate, waiting_weeks, benefit_period, own_occupation, children_cover,
                                            premium_amount, premium_frequency, premium_basis, in_trust, payout_to, employment_income_id)
    values (v.case_id, v.client_id, v.policy_type, v.life_kind, v.basis, v.cover_amount, v.salary_multiple, v.cover_falls_with,
            v.falls_with_liability_id, v.cover_fall_rate, v.cover_shape, v.start_date, v.end_date, v.end_age, v.benefit_amount,
            v.benefit_increase, v.benefit_increase_rate, v.waiting_weeks, v.benefit_period, v.own_occupation, v.children_cover,
            v.premium_amount, v.premium_frequency, v.premium_basis, v.in_trust, v.payout_to, v.employment_income_id)
    returning * into saved;
  else
    update public.protection_policies set
      policy_type = v.policy_type, life_kind = v.life_kind, basis = v.basis, cover_amount = v.cover_amount, salary_multiple = v.salary_multiple,
      cover_falls_with = v.cover_falls_with, falls_with_liability_id = v.falls_with_liability_id, cover_fall_rate = v.cover_fall_rate,
      cover_shape = v.cover_shape, start_date = v.start_date, end_date = v.end_date, end_age = v.end_age, benefit_amount = v.benefit_amount,
      benefit_increase = v.benefit_increase, benefit_increase_rate = v.benefit_increase_rate, waiting_weeks = v.waiting_weeks,
      benefit_period = v.benefit_period, own_occupation = v.own_occupation, children_cover = v.children_cover, premium_amount = v.premium_amount,
      premium_frequency = v.premium_frequency, premium_basis = v.premium_basis, in_trust = v.in_trust, payout_to = v.payout_to,
      employment_income_id = v.employment_income_id
    where id = p_id
    returning * into saved;
    if not found then
      raise exception using errcode = 'no_data_found', message = 'Policy not found.';
    end if;
    delete from public.policy_lives where policy_id = saved.id;
  end if;

  insert into public.policy_lives (policy_id, case_id, client_id, person_id)
  select saved.id, saved.case_id, saved.client_id, x::uuid from jsonb_array_elements_text(p_lives) x;

  return saved;
end;
$$;

-- ---------------------------------------------------------------------------
-- duplicate_scenario copies the scenario's changes to protection policies (FAT-104); otherwise as in 20261224000000.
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

  -- Its decisions (FAT-159), DC withdrawal plans (FAT-68), investment sales (FAT-89), property sales (FAT-90), bond withdrawals (FAT-93),
  -- transfers (FAT-173), spending changes (FAT-100), changes to liabilities (FAT-101), payments into accounts and bond top-ups
  -- (FAT-103, onto the copied plans) and changes to protection policies (FAT-104): the same records, same case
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

-- ---------------------------------------------------------------------------
-- clone_case copies the protection policies (FAT-104); otherwise as in 20261226000000.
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
