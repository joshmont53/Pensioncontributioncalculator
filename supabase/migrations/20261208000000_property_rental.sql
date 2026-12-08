-- FAT-78: property, and rental income linked to it (docs/cashflow/data-model.md
-- section 4.4). Agreed with the adviser on 2026-12-08:
--
--   asset_types       + property (category property, growth from economic.propertyGrowth)
--   property_details  1:1 for a property: its use, purchase price, date and
--                     costs (kept for capital gains tax in Phase 3h) and
--                     whether the owners are joint tenants. Sale costs and
--                     main-residence relief periods come with 3h.
--   rental_details    1:1 for a rental income: its property, void months
--                     (null = the rental void months setting) and yearly
--                     expenses. The property allowance, rent-a-room and
--                     Section 24 come in FAT-79 and FAT-80.
--   incomes           + escalation 'rental' (economic.rentalGrowth); a rental
--                     income has no person (it's split by the property's
--                     owners' shares) and must have its rental_details.
--
-- Rules, checked at the end of each transaction: a property has its details,
-- no annual charge, a purchase date no later than its valuation date, and
-- joint tenants hold equal shares (check_asset_rules); a rental income has its
-- details, and its property is in the same case (check_rental_rules and the
-- foreign keys). A property with rental income can't be deleted until the
-- rent is (no cascade: income is never removed quietly). save_property()
-- writes the asset, its owners and its details at once; save_income() now
-- writes rental details too. clone_case copies both.
-- No rental incomes were on dev when this was written (checked 2026-12-08).

insert into public.asset_types (code, category, label, default_growth_key, sort_order)
values ('property', 'property', 'Property', 'economic.propertyGrowth', 300);

-- ---------------------------------------------------------------------------
-- property_details
-- ---------------------------------------------------------------------------
create table public.property_details (
  asset_id        uuid primary key,
  owner_id        uuid not null default auth.uid() references auth.users (id) on delete cascade,
  case_id         uuid not null,
  category        text not null default 'property' check (category = 'property'),
  property_use    text not null check (property_use in ('main_residence', 'second_home', 'buy_to_let', 'holiday_let', 'commercial', 'land', 'overseas')),
  purchase_price  numeric(14,2) check (purchase_price >= 0),
  purchase_date   date,
  purchase_costs  numeric(14,2) check (purchase_costs >= 0),
  joint_tenancy   boolean not null default false,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  foreign key (asset_id, owner_id) references public.assets (id, owner_id) on delete cascade,
  foreign key (asset_id, case_id) references public.assets (id, case_id) on delete cascade,
  foreign key (asset_id, category) references public.assets (id, category) on delete cascade on update cascade
);
comment on table public.property_details is 'A property''s details (FAT-78).';
comment on column public.property_details.purchase_price is 'For capital gains tax on a sale (Phase 3h); null = not known.';
comment on column public.property_details.purchase_costs is 'Stamp duty, legal and survey fees on purchase, for capital gains tax (Phase 3h).';
comment on column public.property_details.joint_tenancy is 'Joint tenants (equal shares, passing to the others on death) rather than tenants in common. Used from Phase 8.';

create index property_details_owner_idx on public.property_details (owner_id);
create index property_details_case_idx  on public.property_details (case_id);

create trigger property_details_updated_at before update on public.property_details for each row execute function public.set_updated_at();

alter table public.property_details enable row level security;
revoke all on public.property_details from anon;
create policy property_details_select_own on public.property_details for select to authenticated using (owner_id = (select auth.uid()));
create policy property_details_insert_own on public.property_details for insert to authenticated with check (owner_id = (select auth.uid()));
create policy property_details_update_own on public.property_details for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy property_details_delete_own on public.property_details for delete to authenticated using (owner_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- The rules across the asset tables, now with properties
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
  cash    public.cash_details;
  prop    public.property_details;
begin
  -- separate branches: a CASE expression reads both record fields, and an assets row has no asset_id
  if tg_table_name = 'assets' then
    aid := coalesce(new.id, old.id);
  else
    aid := coalesce(new.asset_id, old.asset_id);
  end if;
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
  elsif a.category = 'cash' then
    select * into cash from public.cash_details where asset_id = aid;
    if not found then
      raise exception using errcode = 'check_violation',
        message = 'new row violates constraint "cash_details_required": a cash account needs its details';
    end if;
    if a.growth_rate is not null or a.annual_charge is not null then
      raise exception using errcode = 'check_violation',
        message = 'new row violates constraint "cash_details_interest": a cash account''s interest rate is in its details, with no growth rate or charge';
    end if;
    if cash.is_cash_isa and owners <> 1 then
      raise exception using errcode = 'check_violation',
        message = 'new row violates constraint "asset_ownership_isa_one_owner": a cash ISA has exactly one owner';
    end if;
  elsif a.category = 'property' then
    select * into prop from public.property_details where asset_id = aid;
    if not found then
      raise exception using errcode = 'check_violation',
        message = 'new row violates constraint "property_details_required": a property needs its details';
    end if;
    if a.annual_charge is not null then
      raise exception using errcode = 'check_violation',
        message = 'new row violates constraint "property_details_no_charge": a property has no annual charge';
    end if;
    if prop.purchase_date is not null and prop.purchase_date > a.value_as_at then
      raise exception using errcode = 'check_violation',
        message = 'new row violates constraint "property_details_purchase_date": the purchase date can''t be after the valuation date';
    end if;
    if prop.joint_tenancy and (owners < 2 or (select max(x.share) - min(x.share) from public.asset_ownership x where x.asset_id = aid) > 0) then
      raise exception using errcode = 'check_violation',
        message = 'new row violates constraint "property_details_joint_tenancy": joint tenants own a property in equal shares, so it needs two or more owners with the same share';
    end if;
  end if;
  return null;
end;
$$;
revoke execute on function public.check_asset_rules() from public, anon, authenticated;

create constraint trigger property_details_rules
  after insert or update or delete on public.property_details
  deferrable initially deferred
  for each row execute function public.check_asset_rules();

-- ---------------------------------------------------------------------------
-- save_property: creates (p_id null) or replaces a property, its owners and
-- its details in one go. p_asset and p_details are the columns as JSON;
-- p_owners is [{"person_id": ..., "share": ...}, ...].
-- ---------------------------------------------------------------------------
create or replace function public.save_property(p_id uuid, p_asset jsonb, p_owners jsonb, p_details jsonb)
returns public.assets
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v     public.assets;
  d     public.property_details;
  saved public.assets;
begin
  v := jsonb_populate_record(null::public.assets, p_asset);
  d := jsonb_populate_record(null::public.property_details, p_details);
  if p_owners is null or jsonb_typeof(p_owners) <> 'array' or jsonb_array_length(p_owners) = 0 then
    raise exception using errcode = 'check_violation',
      message = 'new row violates constraint "asset_ownership_total": an asset''s ownership shares must add up to 100 percent';
  end if;

  if p_id is null then
    insert into public.assets (case_id, client_id, category, asset_type, name, current_value, value_as_at, growth_rate, notes)
    values (v.case_id, v.client_id, 'property', 'property', v.name, v.current_value, v.value_as_at, v.growth_rate, v.notes)
    returning * into saved;
  else
    update public.assets set
      name = v.name, current_value = v.current_value, value_as_at = v.value_as_at, growth_rate = v.growth_rate, notes = v.notes
    where id = p_id and category = 'property'
    returning * into saved;
    if not found then
      raise exception using errcode = 'no_data_found', message = 'Property not found.';
    end if;
    delete from public.asset_ownership where asset_id = saved.id;
    delete from public.property_details where asset_id = saved.id;
  end if;

  insert into public.asset_ownership (asset_id, case_id, client_id, person_id, share)
  select saved.id, saved.case_id, saved.client_id, (o->>'person_id')::uuid, (o->>'share')::numeric
  from jsonb_array_elements(p_owners) o;

  insert into public.property_details (asset_id, case_id, property_use, purchase_price, purchase_date, purchase_costs, joint_tenancy)
  values (saved.id, saved.case_id, d.property_use, d.purchase_price, d.purchase_date, d.purchase_costs, coalesce(d.joint_tenancy, false));

  return saved;
end;
$$;
comment on function public.save_property(uuid, jsonb, jsonb, jsonb)
  is 'Creates or replaces a property, its owners and its details atomically (FAT-78). Runs as the caller (RLS applies).';
revoke execute on function public.save_property(uuid, jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.save_property(uuid, jsonb, jsonb, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- incomes: rental growth, and a rental income has no single recipient
-- ---------------------------------------------------------------------------
alter table public.incomes drop constraint incomes_escalation_type_check;
alter table public.incomes add constraint incomes_escalation_type_check
  check (escalation_type in ('none', 'cpi', 'rpi', 'earnings', 'salary', 'rental', 'fixed'));
alter table public.incomes add constraint incomes_rental_no_person check (income_type <> 'rental' or person_id is null);
alter table public.incomes add constraint incomes_id_case_key unique (id, case_id);
comment on column public.incomes.escalation_type is 'none, cpi, rpi, earnings, salary (salary growth), rental (rental growth, FAT-78) or fixed.';

-- ---------------------------------------------------------------------------
-- rental_details (1:1 with a rental income)
-- ---------------------------------------------------------------------------
create table public.rental_details (
  income_id          uuid primary key,
  owner_id           uuid not null default auth.uid() references auth.users (id) on delete cascade,
  case_id            uuid not null,
  income_type        text not null default 'rental' check (income_type = 'rental'),
  property_asset_id  uuid not null,
  property_category  text not null default 'property' check (property_category = 'property'),
  void_months        numeric(4,2) check (void_months between 0 and 12),
  annual_expenses    numeric(14,2) not null default 0 check (annual_expenses >= 0),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  foreign key (income_id, owner_id) references public.incomes (id, owner_id) on delete cascade,
  foreign key (income_id, income_type) references public.incomes (id, income_type) on delete cascade on update cascade,
  foreign key (income_id, case_id) references public.incomes (id, case_id) on delete cascade,
  -- the property is in the same case; no cascade: a property with rent can't be deleted until the rent is
  foreign key (property_asset_id, case_id) references public.assets (id, case_id),
  foreign key (property_asset_id, property_category) references public.assets (id, category)
);
comment on table public.rental_details is 'A rental income''s property, void months and expenses (FAT-78). Every rental income has one.';
comment on column public.rental_details.void_months is 'Months a year the property is empty, 0 to 12; null = the rental void months setting (economic.rentalVoidMonths).';
comment on column public.rental_details.annual_expenses is 'Allowable expenses a year, in the case''s base-year money; they rise with the rent.';

create index rental_details_owner_idx    on public.rental_details (owner_id);
create index rental_details_case_idx     on public.rental_details (case_id);
create index rental_details_property_idx on public.rental_details (property_asset_id);

create trigger rental_details_updated_at before update on public.rental_details for each row execute function public.set_updated_at();

alter table public.rental_details enable row level security;
revoke all on public.rental_details from anon;
create policy rental_details_select_own on public.rental_details for select to authenticated using (owner_id = (select auth.uid()));
create policy rental_details_insert_own on public.rental_details for insert to authenticated with check (owner_id = (select auth.uid()));
create policy rental_details_update_own on public.rental_details for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy rental_details_delete_own on public.rental_details for delete to authenticated using (owner_id = (select auth.uid()));

-- A rental income has its details, checked at the end of each transaction.
create or replace function public.check_rental_rules()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  iid uuid;
  t   text;
begin
  if tg_table_name = 'incomes' then
    iid := coalesce(new.id, old.id);
  else
    iid := coalesce(new.income_id, old.income_id);
  end if;
  select income_type into t from public.incomes where id = iid;
  -- the income was deleted (or cascaded), or isn't rental: nothing to check
  if not found or t <> 'rental' then
    return null;
  end if;
  if not exists (select 1 from public.rental_details where income_id = iid) then
    raise exception using errcode = 'check_violation',
      message = 'new row violates constraint "rental_details_required": a rental income needs its property';
  end if;
  return null;
end;
$$;
revoke execute on function public.check_rental_rules() from public, anon, authenticated;

create constraint trigger incomes_rental_rules
  after insert or update on public.incomes
  deferrable initially deferred
  for each row execute function public.check_rental_rules();
create constraint trigger rental_details_rules
  after insert or update or delete on public.rental_details
  deferrable initially deferred
  for each row execute function public.check_rental_rules();

-- ---------------------------------------------------------------------------
-- save_income writes rental details too. p_details for a rental income:
-- {"property_asset_id": ..., "void_months": ... | null, "annual_expenses": ...}.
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
                                start_tax_year, end_tax_year, escalation_type, escalation_rate, certainty)
    values (v.case_id, v.client_id, v.person_id, v.income_type, v.description, v.amount, v.frequency,
            v.start_tax_year, v.end_tax_year, v.escalation_type, v.escalation_rate, coalesce(v.certainty, 'confirmed'))
    returning * into inc;
  else
    -- details go first, so a change of type isn't blocked by the old type's row
    delete from public.employment_details where income_id = p_id;
    delete from public.self_employment_details where income_id = p_id;
    delete from public.rental_details where income_id = p_id;
    update public.incomes set
      person_id = v.person_id, income_type = v.income_type, description = v.description, amount = v.amount,
      frequency = v.frequency, start_tax_year = v.start_tax_year, end_tax_year = v.end_tax_year,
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
      insert into public.rental_details (income_id, case_id, property_asset_id, void_months, annual_expenses)
      values (inc.id, inc.case_id, (p_details->>'property_asset_id')::uuid, (p_details->>'void_months')::numeric,
              coalesce((p_details->>'annual_expenses')::numeric, 0));
    else
      raise exception using errcode = 'check_violation', message = 'This type of income has no details.';
    end if;
  end if;

  return inc;
end;
$$;

-- ---------------------------------------------------------------------------
-- clone_case copies property details (step 9) and rental details (step 10).
-- The rest is unchanged from 20261207060000.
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
                                            mpaa_triggered_on, small_pots_taken)
  select new_case.id, p.client_id, p.person_id, p.age_at_death,
         p.lsa_used, p.lsdba_used, p.pension_protection, p.protected_amount, p.protected_lsa, p.protected_lsdba,
         p.mpaa_triggered_on, p.small_pots_taken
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

    insert into public.property_details (asset_id, case_id, property_use, purchase_price, purchase_date, purchase_costs, joint_tenancy)
    select new_id, new_case.id, pd.property_use, pd.purchase_price, pd.purchase_date, pd.purchase_costs, pd.joint_tenancy
    from public.property_details pd where pd.asset_id = src_asset.id;

    -- its withdrawal plans (FAT-68), for the copied scenarios
    insert into public.scenario_events (case_id, scenario_id, event_type, person_id, dc_pension_id, trigger_kind, trigger_value, params, sort_order)
    select new_case.id, ns.id, e.event_type, e.person_id, new_id, e.trigger_kind, e.trigger_value, e.params, e.sort_order
    from public.scenario_events e
    join public.scenarios ns on ns.case_id = new_case.id and ns.cloned_from_scenario_id = e.scenario_id
    where e.dc_pension_id = src_asset.id;
  end loop;

  -- 10. Rental incomes' details (FAT-78): the copied income and its copied property.
  insert into public.rental_details (income_id, case_id, property_asset_id, void_months, annual_expenses)
  select (income_map->>rd.income_id::text)::uuid, new_case.id, (asset_map->>rd.property_asset_id::text)::uuid, rd.void_months, rd.annual_expenses
  from public.rental_details rd
  where rd.case_id = src.id;

  return new_case;
end;
$$;
