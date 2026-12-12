-- FAT-100: spending (data-model.md, "Spending: Phase 4"). Design and rulings:
-- docs/superpowers/plans/2026-12-12-spending.md.
--
--   outgoings        one row per item of spending: regular, repeating (every N years), one-off or a gift. Amounts are in
--                    the case's base-year money and rise at the item's rate (escalation_type, escalation_rate: the margin
--                    over CPI or the set rate). When it starts (now, a tax year, an age, retirement) and ends (never, a
--                    tax year, an age, the first or second death); survivor_share is what's kept after a death.
--   outgoing_shares  who pays it: no rows is joint, split equally between the living clients; one row (share 1) is
--                    one person's.
--   gift_details     a gift's recipient (a person in the household or a name) and its inheritance tax treatment
--                    (used from Phase 8, FAT-126).
--   outgoing_steps   step changes: from a tax year, an age or retirement, the amount becomes another.
--   scenario_events  spending_change, with outgoing_id: a different amount, a later start or an earlier stop from a tax
--                    year, or left out. params {change, amount}, checked by Zod (SpendingChangeParamsSchema).
--
-- save_outgoing writes an item and its parts in one transaction. clone_case and duplicate_scenario copy it all.

create table public.outgoings (
  id                   uuid primary key default gen_random_uuid(),
  owner_id             uuid not null default auth.uid() references auth.users (id) on delete cascade,
  case_id              uuid not null,
  client_id            uuid not null,
  kind                 text not null check (kind in ('regular', 'repeating', 'one_off', 'gift')),
  description          text not null check (length(btrim(description)) between 1 and 200),
  category             text not null check (category in ('living_costs', 'asset_purchases', 'gifts_support', 'professional_fees', 'housing', 'other')),
  is_essential         boolean not null default true,
  amount               numeric(14,2) not null check (amount > 0),
  frequency            text not null check (frequency in ('monthly', 'annual', 'once')),
  every_years          smallint check (every_years between 2 and 50),
  start_kind           text not null default 'now' check (start_kind in ('now', 'tax_year', 'age', 'retirement')),
  start_tax_year       smallint check (start_tax_year between 2000 and 2100),
  start_age            smallint check (start_age between 0 and 120),
  start_age_person_id  uuid,
  end_kind             text not null default 'never' check (end_kind in ('never', 'tax_year', 'age', 'first_death', 'second_death')),
  end_tax_year         smallint check (end_tax_year between 2000 and 2100),
  end_age              smallint check (end_age between 0 and 120),
  end_age_person_id    uuid,
  escalation_type      text not null default 'cpi' check (escalation_type in ('cpi', 'rpi', 'cpi_plus', 'fixed', 'none')),
  escalation_rate      numeric(7,5) check (escalation_rate between -0.1 and 0.2),
  survivor_share       numeric(5,4) check (survivor_share between 0 and 1),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  foreign key (case_id, owner_id) references public.cases (id, owner_id) on delete cascade,
  foreign key (case_id, client_id) references public.cases (id, client_id) on delete cascade,
  foreign key (start_age_person_id, client_id) references public.people (id, client_id) on delete set null (start_age_person_id),
  foreign key (end_age_person_id, client_id) references public.people (id, client_id) on delete set null (end_age_person_id),
  constraint outgoings_id_case_key unique (id, case_id),
  constraint outgoings_frequency check (
    (kind = 'regular' and frequency in ('monthly', 'annual')) or (kind = 'repeating' and frequency = 'annual')
    or (kind = 'one_off' and frequency = 'once') or (kind = 'gift' and frequency in ('once', 'annual'))),
  constraint outgoings_every_years check ((kind = 'repeating') = (every_years is not null)),
  constraint outgoings_once check (frequency <> 'once' or (start_kind = 'tax_year' and start_tax_year is not null)),
  constraint outgoings_start check (
    (start_kind <> 'tax_year' or start_tax_year is not null) and (start_kind <> 'age' or start_age is not null)),
  constraint outgoings_end check (
    (end_kind <> 'tax_year' or end_tax_year is not null) and (end_kind <> 'age' or end_age is not null)),
  constraint outgoings_end_after_start check (
    start_kind <> 'tax_year' or end_kind <> 'tax_year' or end_tax_year >= start_tax_year),
  constraint outgoings_rate check ((escalation_type in ('cpi_plus', 'fixed')) = (escalation_rate is not null))
);
comment on table public.outgoings is 'Spending (FAT-100): one row per item, in the case''s base-year money. Who pays it is outgoing_shares; a gift''s details gift_details; step changes outgoing_steps. Copied by clone_case.';
comment on column public.outgoings.survivor_share is 'After a client''s death, the share of the amount still spent (null: all of it).';
comment on column public.outgoings.escalation_rate is 'The margin over CPI (cpi_plus) or the set rate (fixed); null otherwise.';

create table public.outgoing_shares (
  outgoing_id  uuid not null references public.outgoings (id) on delete cascade,
  owner_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  case_id      uuid not null,
  client_id    uuid not null,
  person_id    uuid not null,
  share        numeric(5,4) not null check (share > 0 and share <= 1),
  primary key (outgoing_id, person_id),
  foreign key (outgoing_id, case_id) references public.outgoings (id, case_id) on delete cascade,
  foreign key (person_id, client_id) references public.people (id, client_id) on delete cascade
);
comment on table public.outgoing_shares is 'Who pays an item of spending (FAT-100). No rows: joint, split equally between the living clients.';

create table public.gift_details (
  outgoing_id          uuid primary key references public.outgoings (id) on delete cascade,
  owner_id             uuid not null default auth.uid() references auth.users (id) on delete cascade,
  case_id              uuid not null,
  client_id            uuid not null,
  recipient_person_id  uuid,
  recipient_name       text check (recipient_name is null or length(btrim(recipient_name)) between 1 and 200),
  treatment            text not null check (treatment in ('pet', 'normal_expenditure', 'annual_exemption')),
  foreign key (outgoing_id, case_id) references public.outgoings (id, case_id) on delete cascade,
  foreign key (recipient_person_id, client_id) references public.people (id, client_id) on delete set null (recipient_person_id),
  constraint gift_details_recipient check (recipient_person_id is not null or recipient_name is not null)
);
comment on table public.gift_details is 'A gift''s recipient and inheritance tax treatment (FAT-100; applied from Phase 8, FAT-126).';

create table public.outgoing_steps (
  id             uuid primary key default gen_random_uuid(),
  outgoing_id    uuid not null references public.outgoings (id) on delete cascade,
  owner_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  case_id        uuid not null,
  client_id      uuid not null,
  from_kind      text not null check (from_kind in ('tax_year', 'age', 'retirement')),
  from_tax_year  smallint check (from_tax_year between 2000 and 2100),
  from_age       smallint check (from_age between 0 and 120),
  person_id      uuid,
  amount         numeric(14,2) not null check (amount >= 0),
  sort_order     smallint not null default 0,
  foreign key (outgoing_id, case_id) references public.outgoings (id, case_id) on delete cascade,
  foreign key (person_id, client_id) references public.people (id, client_id) on delete set null (person_id),
  constraint outgoing_steps_from check ((from_kind <> 'tax_year' or from_tax_year is not null) and (from_kind <> 'age' or from_age is not null))
);
comment on table public.outgoing_steps is 'Step changes to an item of spending (FAT-100): from a tax year, an age or retirement, the amount becomes this.';

create index outgoings_owner_idx on public.outgoings (owner_id);
create index outgoings_case_idx on public.outgoings (case_id, client_id);
create index outgoings_start_person_idx on public.outgoings (start_age_person_id);
create index outgoings_end_person_idx on public.outgoings (end_age_person_id);
create index outgoing_shares_owner_idx on public.outgoing_shares (owner_id);
create index outgoing_shares_case_idx on public.outgoing_shares (outgoing_id, case_id);
create index outgoing_shares_person_idx on public.outgoing_shares (person_id, client_id);
create index gift_details_owner_idx on public.gift_details (owner_id);
create index gift_details_case_idx on public.gift_details (outgoing_id, case_id);
create index gift_details_recipient_idx on public.gift_details (recipient_person_id, client_id);
create index outgoing_steps_owner_idx on public.outgoing_steps (owner_id);
create index outgoing_steps_outgoing_idx on public.outgoing_steps (outgoing_id, case_id);
create index outgoing_steps_person_idx on public.outgoing_steps (person_id, client_id);

create trigger outgoings_updated_at before update on public.outgoings for each row execute function public.set_updated_at();

alter table public.outgoings enable row level security;
alter table public.outgoing_shares enable row level security;
alter table public.gift_details enable row level security;
alter table public.outgoing_steps enable row level security;
revoke all on public.outgoings from anon;
revoke all on public.outgoing_shares from anon;
revoke all on public.gift_details from anon;
revoke all on public.outgoing_steps from anon;
create policy outgoings_select_own on public.outgoings for select to authenticated using (owner_id = (select auth.uid()));
create policy outgoings_insert_own on public.outgoings for insert to authenticated with check (owner_id = (select auth.uid()));
create policy outgoings_update_own on public.outgoings for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy outgoings_delete_own on public.outgoings for delete to authenticated using (owner_id = (select auth.uid()));
create policy outgoing_shares_select_own on public.outgoing_shares for select to authenticated using (owner_id = (select auth.uid()));
create policy outgoing_shares_insert_own on public.outgoing_shares for insert to authenticated with check (owner_id = (select auth.uid()));
create policy outgoing_shares_update_own on public.outgoing_shares for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy outgoing_shares_delete_own on public.outgoing_shares for delete to authenticated using (owner_id = (select auth.uid()));
create policy gift_details_select_own on public.gift_details for select to authenticated using (owner_id = (select auth.uid()));
create policy gift_details_insert_own on public.gift_details for insert to authenticated with check (owner_id = (select auth.uid()));
create policy gift_details_update_own on public.gift_details for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy gift_details_delete_own on public.gift_details for delete to authenticated using (owner_id = (select auth.uid()));
create policy outgoing_steps_select_own on public.outgoing_steps for select to authenticated using (owner_id = (select auth.uid()));
create policy outgoing_steps_insert_own on public.outgoing_steps for insert to authenticated with check (owner_id = (select auth.uid()));
create policy outgoing_steps_update_own on public.outgoing_steps for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy outgoing_steps_delete_own on public.outgoing_steps for delete to authenticated using (owner_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- scenario_events: spending changes
-- ---------------------------------------------------------------------------
alter table public.scenario_events add column outgoing_id uuid;
alter table public.scenario_events
  add constraint scenario_events_outgoing_fkey foreign key (outgoing_id, case_id) references public.outgoings (id, case_id) on delete cascade;
create index scenario_events_outgoing_idx on public.scenario_events (outgoing_id);
comment on column public.scenario_events.outgoing_id is 'The item of spending a spending_change changes (FAT-100).';

alter table public.scenario_events drop constraint scenario_events_event_type_check;
alter table public.scenario_events add constraint scenario_events_event_type_check
  check (event_type in ('defer_state_pension', 'take_db_pension', 'dc_drawdown', 'dc_ufpls', 'dc_tfc_only', 'dc_small_pot', 'investment_sale', 'property_sale', 'bond_withdrawal', 'investment_subscription', 'transfer', 'spending_change'));
alter table public.scenario_events add constraint scenario_events_outgoing_only check (outgoing_id is null or event_type = 'spending_change');
alter table public.scenario_events add constraint scenario_events_spending_change check (
  event_type <> 'spending_change'
  or (outgoing_id is not null
      and state_pension_id is null and db_pension_id is null and dc_pension_id is null and investment_id is null and property_id is null and bond_id is null
      and asset_id is null and target_asset_id is null
      and params->>'change' in ('amount', 'later_start', 'earlier_stop', 'left_out')
      and (case when params->>'change' = 'left_out' then trigger_kind is null and trigger_value is null
                else trigger_kind is not distinct from 'tax_year' and coalesce(trigger_value between 2000 and 2100, false) end)
      and (params->>'change' <> 'amount' or (jsonb_typeof(params->'amount') = 'number' and (params->>'amount')::numeric >= 0))));

comment on table public.scenario_events is 'A scenario''s decisions: pension choices (FAT-159), DC withdrawal plans (FAT-68), investment sales (FAT-89), property sales (FAT-90), bond withdrawals (FAT-93), new VCT, EIS and SEIS subscriptions (FAT-98), transfers (FAT-173) and spending changes (FAT-100); Phase 7 adds more types. params checked by Zod per event_type. Copied by clone_case and duplicate_scenario.';

-- ---------------------------------------------------------------------------
-- save_outgoing: an item, who pays it, its gift details and its steps, in one transaction (every field is saved).
-- p_person_id null: joint. p_gift null: not a gift. p_steps: an array, in order.
-- ---------------------------------------------------------------------------
create or replace function public.save_outgoing(p_id uuid, p_outgoing jsonb, p_person_id uuid, p_gift jsonb, p_steps jsonb)
returns public.outgoings
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v     public.outgoings;
  saved public.outgoings;
begin
  v := jsonb_populate_record(null::public.outgoings, p_outgoing);
  if (v.kind = 'gift') <> (p_gift is not null and jsonb_typeof(p_gift) = 'object') then
    raise exception using errcode = 'check_violation',
      message = 'new row violates constraint "gift_details_kind": a gift, and only a gift, has a recipient and treatment';
  end if;
  if p_steps is not null and jsonb_typeof(p_steps) = 'array' and jsonb_array_length(p_steps) > 0 and v.kind not in ('regular', 'repeating') then
    raise exception using errcode = 'check_violation',
      message = 'new row violates constraint "outgoing_steps_kind": only regular and repeating spending can change over time';
  end if;

  if p_id is null then
    insert into public.outgoings (case_id, client_id, kind, description, category, is_essential, amount, frequency, every_years,
                                  start_kind, start_tax_year, start_age, start_age_person_id, end_kind, end_tax_year, end_age, end_age_person_id,
                                  escalation_type, escalation_rate, survivor_share)
    values (v.case_id, v.client_id, v.kind, v.description, v.category, coalesce(v.is_essential, true), v.amount, v.frequency, v.every_years,
            coalesce(v.start_kind, 'now'), v.start_tax_year, v.start_age, v.start_age_person_id, coalesce(v.end_kind, 'never'), v.end_tax_year, v.end_age, v.end_age_person_id,
            coalesce(v.escalation_type, 'cpi'), v.escalation_rate, v.survivor_share)
    returning * into saved;
  else
    update public.outgoings set
      kind = v.kind, description = v.description, category = v.category, is_essential = coalesce(v.is_essential, true), amount = v.amount,
      frequency = v.frequency, every_years = v.every_years,
      start_kind = coalesce(v.start_kind, 'now'), start_tax_year = v.start_tax_year, start_age = v.start_age, start_age_person_id = v.start_age_person_id,
      end_kind = coalesce(v.end_kind, 'never'), end_tax_year = v.end_tax_year, end_age = v.end_age, end_age_person_id = v.end_age_person_id,
      escalation_type = coalesce(v.escalation_type, 'cpi'), escalation_rate = v.escalation_rate, survivor_share = v.survivor_share
    where id = p_id
    returning * into saved;
    if not found then
      raise exception using errcode = 'no_data_found', message = 'Spending not found.';
    end if;
    delete from public.outgoing_shares where outgoing_id = saved.id;
    delete from public.gift_details where outgoing_id = saved.id;
    delete from public.outgoing_steps where outgoing_id = saved.id;
  end if;

  if p_person_id is not null then
    insert into public.outgoing_shares (outgoing_id, case_id, client_id, person_id, share)
    values (saved.id, saved.case_id, saved.client_id, p_person_id, 1);
  end if;

  if saved.kind = 'gift' then
    insert into public.gift_details (outgoing_id, case_id, client_id, recipient_person_id, recipient_name, treatment)
    values (saved.id, saved.case_id, saved.client_id, nullif(p_gift->>'recipient_person_id', '')::uuid, nullif(btrim(p_gift->>'recipient_name'), ''), p_gift->>'treatment');
  end if;

  insert into public.outgoing_steps (outgoing_id, case_id, client_id, from_kind, from_tax_year, from_age, person_id, amount, sort_order)
  select saved.id, saved.case_id, saved.client_id, s->>'from_kind', (s->>'from_tax_year')::smallint, (s->>'from_age')::smallint, nullif(s->>'person_id', '')::uuid,
         (s->>'amount')::numeric, (ord - 1)::smallint
  from jsonb_array_elements(coalesce(p_steps, '[]'::jsonb)) with ordinality as t(s, ord);

  return saved;
end;
$$;

-- ---------------------------------------------------------------------------
-- duplicate_scenario copies the scenario's spending changes (FAT-100); otherwise as in 20261218000000.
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
  -- transfers (FAT-173) and spending changes (FAT-100): the same records, same case
  insert into public.scenario_events (case_id, scenario_id, event_type, person_id, state_pension_id, db_pension_id, dc_pension_id, investment_id, property_id, bond_id, asset_id, target_asset_id, outgoing_id, trigger_kind, trigger_value, params, sort_order)
  select e.case_id, new_scenario.id, e.event_type, e.person_id, e.state_pension_id, e.db_pension_id,
         coalesce((asset_map->>e.dc_pension_id::text)::uuid, e.dc_pension_id),
         coalesce((asset_map->>e.investment_id::text)::uuid, e.investment_id),
         e.property_id,
         coalesce((asset_map->>e.bond_id::text)::uuid, e.bond_id),
         coalesce((asset_map->>e.asset_id::text)::uuid, e.asset_id),
         coalesce((asset_map->>e.target_asset_id::text)::uuid, e.target_asset_id),
         e.outgoing_id,
         e.trigger_kind, e.trigger_value, e.params, e.sort_order
  from public.scenario_events e
  where e.scenario_id = src.id;

  return new_scenario;
end;
$$;

-- ---------------------------------------------------------------------------
-- clone_case copies the spending (FAT-100); otherwise as in 20261218000000.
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

  return new_case;
end;
$$;

