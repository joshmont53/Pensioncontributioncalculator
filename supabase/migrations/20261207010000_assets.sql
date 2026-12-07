-- FAT-67: assets, as in the target data model (docs/cashflow/data-model.md
-- section 4.4), built for defined contribution pensions first. Other asset
-- categories add their asset types and detail tables in Phases 3c to 5.
--
-- Replaces dc_pensions (20261207000000), which held DC pots in a table of their
-- own; the data model keeps every asset in one table, so the balance sheet
-- (Phase 5), the shortfall engine's draw order (Phase 6) and IHT (Phase 8)
-- read them in one place. dc_pensions was empty on dev when this replaced it.
--
--   asset_types         reference list (seeded, read-only): code, category,
--                       label, the growth setting it uses by default
--   assets              one row per asset in a case: value at a date, its own
--                       growth rate and charge (both optional)
--   asset_ownership     who owns it, in shares totalling 1; a pension has
--                       exactly one owner (pensions can't be held jointly)
--   dc_pension_details  1:1 for a DC pension: type, how much is already
--                       crystallised, a protected tax-free cash rate (FAT-69)
--                       and a protected pension age
--
-- The rules across these tables (shares total 1, one owner for a pension, a
-- pension has its details, crystallised no more than the value) are checked
-- at the end of each transaction; save_dc_pension() writes all three at once.

drop table public.dc_pensions;

-- ---------------------------------------------------------------------------
-- asset_types (reference)
-- ---------------------------------------------------------------------------
create table public.asset_types (
  code                      text primary key check (code ~ '^[a-z][a-z0-9_]*$'),
  category                  text not null check (category in ('property', 'cash', 'investment', 'pension', 'business', 'tangible', 'other')),
  label                     text not null,
  default_growth_key        text not null check (default_growth_key ~ '^economic\.[A-Za-z]+$'),
  auto_fund_default         boolean not null default false,
  default_funding_priority  smallint,
  sort_order                smallint not null default 0,
  unique (code, category)
);
comment on table public.asset_types is 'Asset types (seeded; changes ship as migrations). default_growth_key is the economic setting used when an asset has no growth rate of its own. Funding defaults are used from Phase 6.';

alter table public.asset_types enable row level security;
revoke all on public.asset_types from anon;
create policy asset_types_read on public.asset_types for select to authenticated using (true);

insert into public.asset_types (code, category, label, default_growth_key, sort_order)
values ('dc_pension', 'pension', 'Defined contribution pension', 'economic.pensionReturn', 100);

-- ---------------------------------------------------------------------------
-- assets
-- ---------------------------------------------------------------------------
create table public.assets (
  id             uuid primary key default gen_random_uuid(),
  owner_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  case_id        uuid not null,
  client_id      uuid not null,
  category       text not null,
  asset_type     text not null,
  name           text not null check (length(btrim(name)) between 1 and 200),
  current_value  numeric(14,2) not null check (current_value >= 0),
  value_as_at    date not null,
  growth_rate    numeric(9,6) check (growth_rate between -0.2 and 0.2),
  annual_charge  numeric(9,6) check (annual_charge between 0 and 0.1),
  notes          text check (length(notes) <= 2000),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (id, owner_id),
  unique (id, case_id),
  unique (id, category),
  foreign key (case_id, owner_id) references public.cases (id, owner_id) on delete cascade,
  foreign key (case_id, client_id) references public.cases (id, client_id) on delete cascade,
  foreign key (asset_type, category) references public.asset_types (code, category)
);
comment on table public.assets is 'Assets in a case (FAT-67: DC pensions so far). The engine projects them. Copied by clone_case.';
comment on column public.assets.current_value is 'The value at value_as_at (taken as the value at the start of the case''s first tax year).';
comment on column public.assets.growth_rate is 'Growth a year before charges; null = the asset type''s default_growth_key setting.';
comment on column public.assets.annual_charge is 'Charges a year, as a share of the value after growth; null = none.';

create index assets_owner_idx  on public.assets (owner_id);
create index assets_case_idx   on public.assets (case_id, client_id);
create index assets_type_idx   on public.assets (asset_type, category);

create trigger assets_updated_at before update on public.assets for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- asset_ownership
-- ---------------------------------------------------------------------------
create table public.asset_ownership (
  asset_id    uuid not null,
  person_id   uuid not null,
  owner_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  case_id     uuid not null,
  client_id   uuid not null,
  share       numeric(7,6) not null check (share > 0 and share <= 1),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  primary key (asset_id, person_id),
  foreign key (asset_id, owner_id) references public.assets (id, owner_id) on delete cascade,
  foreign key (asset_id, case_id) references public.assets (id, case_id) on delete cascade,
  foreign key (case_id, client_id) references public.cases (id, client_id) on delete cascade,
  -- no cascade: deleting an owner on their own is refused, never the asset left without one
  -- (people are archived, not deleted; deleting the household removes both)
  foreign key (person_id, client_id) references public.people (id, client_id)
);
comment on table public.asset_ownership is 'Who owns each asset, in shares totalling 1 (0.5 = half). A pension has exactly one owner.';

create index asset_ownership_owner_idx  on public.asset_ownership (owner_id);
create index asset_ownership_person_idx on public.asset_ownership (person_id, client_id);
create index asset_ownership_case_idx   on public.asset_ownership (case_id, client_id);

create trigger asset_ownership_updated_at before update on public.asset_ownership for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- dc_pension_details (1:1 with a pension asset)
-- ---------------------------------------------------------------------------
create table public.dc_pension_details (
  asset_id               uuid primary key,
  owner_id               uuid not null default auth.uid() references auth.users (id) on delete cascade,
  case_id                uuid not null,
  category               text not null default 'pension' check (category = 'pension'),
  pension_type           text not null default 'personal' check (pension_type in ('sipp', 'personal', 'workplace', 'gpp', 'ssas', 'other')),
  crystallised_value     numeric(14,2) not null default 0 check (crystallised_value >= 0),
  tfc_rate               numeric(9,6) check (tfc_rate > 0 and tfc_rate <= 1),
  protected_pension_age  smallint check (protected_pension_age between 40 and 60),
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  foreign key (asset_id, owner_id) references public.assets (id, owner_id) on delete cascade,
  foreign key (asset_id, case_id) references public.assets (id, case_id) on delete cascade,
  foreign key (asset_id, category) references public.assets (id, category) on delete cascade on update cascade
);
comment on table public.dc_pension_details is 'A defined contribution pension''s details (FAT-67).';
comment on column public.dc_pension_details.crystallised_value is 'The part of the asset''s value already crystallised (in drawdown); the rest is uncrystallised.';
comment on column public.dc_pension_details.tfc_rate is 'A protected tax-free cash rate for this pot; null = the standard rate (used from FAT-69).';
comment on column public.dc_pension_details.protected_pension_age is 'A protected pension age for this pot; null = the normal minimum pension age.';

create index dc_pension_details_owner_idx on public.dc_pension_details (owner_id);
create index dc_pension_details_case_idx  on public.dc_pension_details (case_id);

create trigger dc_pension_details_updated_at before update on public.dc_pension_details for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table public.assets enable row level security;
alter table public.asset_ownership enable row level security;
alter table public.dc_pension_details enable row level security;
revoke all on public.assets, public.asset_ownership, public.dc_pension_details from anon;

create policy assets_select_own on public.assets for select to authenticated using (owner_id = (select auth.uid()));
create policy assets_insert_own on public.assets for insert to authenticated with check (owner_id = (select auth.uid()));
create policy assets_update_own on public.assets for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy assets_delete_own on public.assets for delete to authenticated using (owner_id = (select auth.uid()));

create policy asset_ownership_select_own on public.asset_ownership for select to authenticated using (owner_id = (select auth.uid()));
create policy asset_ownership_insert_own on public.asset_ownership for insert to authenticated with check (owner_id = (select auth.uid()));
create policy asset_ownership_update_own on public.asset_ownership for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy asset_ownership_delete_own on public.asset_ownership for delete to authenticated using (owner_id = (select auth.uid()));

create policy dc_pension_details_select_own on public.dc_pension_details for select to authenticated using (owner_id = (select auth.uid()));
create policy dc_pension_details_insert_own on public.dc_pension_details for insert to authenticated with check (owner_id = (select auth.uid()));
create policy dc_pension_details_update_own on public.dc_pension_details for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy dc_pension_details_delete_own on public.dc_pension_details for delete to authenticated using (owner_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- The rules across the three tables, checked at the end of the transaction
-- ---------------------------------------------------------------------------
create or replace function public.check_asset_rules()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  aid     uuid;
  a       public.assets;
  owners  integer;
  total   numeric;
  det     public.dc_pension_details;
begin
  aid := case when tg_table_name = 'assets' then coalesce(new.id, old.id) else coalesce(new.asset_id, old.asset_id) end;
  select * into a from public.assets where id = aid;
  -- the asset itself was deleted (or cascaded): nothing to check
  if not found then
    return null;
  end if;

  select count(*), coalesce(sum(share), 0) into owners, total from public.asset_ownership where asset_id = aid;
  if total <> 1 then
    raise exception using errcode = 'check_violation',
      message = 'new row violates constraint "asset_ownership_total": an asset''s ownership shares must add up to 100 percent';
  end if;

  if a.category = 'pension' then
    if owners <> 1 then
      raise exception using errcode = 'check_violation',
        message = 'new row violates constraint "asset_ownership_pension_one_owner": a pension has exactly one owner';
    end if;
    select * into det from public.dc_pension_details where asset_id = aid;
    if not found then
      raise exception using errcode = 'check_violation',
        message = 'new row violates constraint "dc_pension_details_required": a pension needs its details';
    end if;
    if det.crystallised_value > a.current_value then
      raise exception using errcode = 'check_violation',
        message = 'new row violates constraint "dc_pension_details_crystallised": the crystallised amount is more than the value';
    end if;
  end if;
  return null;
end;
$$;
revoke execute on function public.check_asset_rules() from public, anon, authenticated;

create constraint trigger assets_rules
  after insert or update on public.assets
  deferrable initially deferred
  for each row execute function public.check_asset_rules();
create constraint trigger asset_ownership_rules
  after insert or update or delete on public.asset_ownership
  deferrable initially deferred
  for each row execute function public.check_asset_rules();
create constraint trigger dc_pension_details_rules
  after insert or update or delete on public.dc_pension_details
  deferrable initially deferred
  for each row execute function public.check_asset_rules();

-- ---------------------------------------------------------------------------
-- save_dc_pension: creates (p_id null) or replaces a DC pension, its owner
-- and its details in one go. p_asset and p_details are the columns as JSON.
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
    insert into public.assets (case_id, client_id, category, asset_type, name, current_value, value_as_at, growth_rate, annual_charge, notes)
    values (v.case_id, v.client_id, 'pension', 'dc_pension', v.name, v.current_value, v.value_as_at, v.growth_rate, v.annual_charge, v.notes)
    returning * into saved;
  else
    update public.assets set
      name = v.name, current_value = v.current_value, value_as_at = v.value_as_at, growth_rate = v.growth_rate,
      annual_charge = v.annual_charge, notes = v.notes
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

  insert into public.dc_pension_details (asset_id, case_id, pension_type, crystallised_value, tfc_rate, protected_pension_age)
  values (saved.id, saved.case_id, coalesce(d.pension_type, 'personal'), coalesce(d.crystallised_value, 0), d.tfc_rate, d.protected_pension_age);

  return saved;
end;
$$;

-- ---------------------------------------------------------------------------
-- clone_case copies assets with their ownership and details (step 9, in place
-- of dc_pensions). The rest is unchanged from 20261206041000.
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

  -- 9. Assets (FAT-67: DC pensions so far), as entered, in the order they were added,
  -- each with its owners' shares and its details.
  for src_asset in select * from public.assets where case_id = src.id order by created_at, id loop
    insert into public.assets (case_id, client_id, category, asset_type, name, current_value, value_as_at, growth_rate, annual_charge, notes)
    values (new_case.id, src_asset.client_id, src_asset.category, src_asset.asset_type, src_asset.name, src_asset.current_value,
            src_asset.value_as_at, src_asset.growth_rate, src_asset.annual_charge, src_asset.notes)
    returning id into new_id;

    insert into public.asset_ownership (asset_id, case_id, client_id, person_id, share)
    select new_id, new_case.id, ao.client_id, ao.person_id, ao.share
    from public.asset_ownership ao where ao.asset_id = src_asset.id;

    insert into public.dc_pension_details (asset_id, case_id, pension_type, crystallised_value, tfc_rate, protected_pension_age)
    select new_id, new_case.id, dd.pension_type, dd.crystallised_value, dd.tfc_rate, dd.protected_pension_age
    from public.dc_pension_details dd where dd.asset_id = src_asset.id;
  end loop;

  return new_case;
end;
$$;
