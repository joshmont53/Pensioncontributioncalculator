-- FAT-20 (Phase 2): incomes, employment_details and self_employment_details
-- (design: docs/cashflow/data-model.md, "Income").
--
-- An income is a fact of the case: who receives it, how much (per frequency,
-- in the case's valuation-date terms), which tax years, and how it grows.
-- Investment yield, savings interest, pension income and drawdowns are NOT
-- incomes: the engine generates those from assets, pensions and decisions.
--
-- Detail tables are 1:1 with an income of the matching type. The composite
-- foreign key (income_id, income_type) means a detail row can only belong to
-- an income of its own type; changing an income's type is done through
-- save_income(), which removes the old details first.

-- ---------------------------------------------------------------------------
-- incomes
-- ---------------------------------------------------------------------------
create table public.incomes (
  id               uuid primary key default gen_random_uuid(),
  owner_id         uuid not null default auth.uid() references auth.users (id) on delete cascade,
  case_id          uuid not null,
  client_id        uuid not null,
  person_id        uuid,
  income_type      text not null check (income_type in (
                     'employment', 'self_employment', 'partnership', 'company_dividend', 'rental',
                     'other_taxable', 'other_tax_free', 'gift_received', 'inheritance_received')),
  description      text,
  amount           numeric(14,2) not null check (amount >= 0),
  frequency        text not null check (frequency in ('weekly', 'monthly', 'quarterly', 'semi_annual', 'annual', 'one_off')),
  start_tax_year   smallint check (start_tax_year between 2000 and 2100),
  end_tax_year     smallint check (end_tax_year between 2000 and 2100),
  escalation_type  text not null check (escalation_type in ('none', 'cpi', 'rpi', 'earnings', 'salary', 'fixed')),
  escalation_rate  numeric(9,6) check (escalation_rate between -1 and 1),
  certainty        text not null default 'confirmed' check (certainty in ('confirmed', 'expected', 'possible')),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (id, owner_id),
  unique (id, income_type),
  foreign key (case_id, owner_id) references public.cases (id, owner_id) on delete cascade,
  -- the person and the case belong to the same household
  foreign key (case_id, client_id) references public.cases (id, client_id) on delete cascade,
  foreign key (person_id, client_id) references public.people (id, client_id) on delete cascade,
  -- rental income is split by the property's ownership (Phase 3e); everything else has a recipient
  constraint incomes_person_required check (income_type = 'rental' or person_id is not null),
  constraint incomes_years_in_order check (end_tax_year is null or start_tax_year is null or end_tax_year >= start_tax_year),
  -- a one-off is received in a single tax year
  constraint incomes_one_off_single_year check (frequency <> 'one_off' or end_tax_year is null or end_tax_year = start_tax_year),
  -- a rate only for a fixed escalation, and a fixed escalation needs one
  constraint incomes_escalation_rate check ((escalation_type = 'fixed') = (escalation_rate is not null))
);
comment on table public.incomes is 'Income facts for a case (earnings, gifts, other income). Generated income (interest, yield, pensions, drawdown) is not stored here. Copied by clone_case.';
comment on column public.incomes.amount is '£ per frequency, in valuation-date terms; escalates from the year after the case start year.';
comment on column public.incomes.start_tax_year is 'First tax year received (2026 = 2026/27). null = from the case start year.';
comment on column public.incomes.end_tax_year is 'Last tax year received. null = open-ended (employment also stops at retirement or death).';
comment on column public.incomes.escalation_rate is 'Decimal fraction a year, only for escalation_type = fixed (0.03 = 3%).';
comment on column public.incomes.certainty is 'For display (and later what-ifs). Every income is projected whatever its certainty.';

create index incomes_owner_idx  on public.incomes (owner_id);
create index incomes_case_idx   on public.incomes (case_id, client_id);
create index incomes_person_idx on public.incomes (person_id);

create trigger incomes_updated_at
  before update on public.incomes
  for each row execute function public.set_updated_at();

alter table public.incomes enable row level security;
revoke all on public.incomes from anon;
create policy incomes_select_own on public.incomes
  for select to authenticated using (owner_id = (select auth.uid()));
create policy incomes_insert_own on public.incomes
  for insert to authenticated with check (owner_id = (select auth.uid()));
create policy incomes_update_own on public.incomes
  for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy incomes_delete_own on public.incomes
  for delete to authenticated using (owner_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- employment_details (1:1 with an employment income)
-- ---------------------------------------------------------------------------
create table public.employment_details (
  income_id         uuid primary key,
  owner_id          uuid not null default auth.uid() references auth.users (id) on delete cascade,
  income_type       text not null default 'employment' check (income_type = 'employment'),
  employment_basis  text not null default 'paye' check (employment_basis in ('paye')),
  bonus_amount      numeric(14,2) not null default 0 check (bonus_amount >= 0),
  is_director       boolean not null default false,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  foreign key (income_id, owner_id) references public.incomes (id, owner_id) on delete cascade,
  foreign key (income_id, income_type) references public.incomes (id, income_type) on delete cascade on update cascade
);
comment on table public.employment_details is 'Employment extras (1:1 with an employment income). No row = no bonus, not a director.';
comment on column public.employment_details.bonus_amount is '£ a year, in valuation-date terms; escalates with the salary.';
comment on column public.employment_details.is_director is 'Directors pay Class 1 NI on an annual earnings period (the engine uses annual earnings for everyone).';

create index employment_details_owner_idx on public.employment_details (owner_id);

create trigger employment_details_updated_at
  before update on public.employment_details
  for each row execute function public.set_updated_at();

alter table public.employment_details enable row level security;
revoke all on public.employment_details from anon;
create policy employment_details_select_own on public.employment_details
  for select to authenticated using (owner_id = (select auth.uid()));
create policy employment_details_insert_own on public.employment_details
  for insert to authenticated with check (owner_id = (select auth.uid()));
create policy employment_details_update_own on public.employment_details
  for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy employment_details_delete_own on public.employment_details
  for delete to authenticated using (owner_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- self_employment_details (1:1 with a self-employment income)
-- Partnership income has no details: the trading allowance can't be used
-- against a partnership profit share.
-- ---------------------------------------------------------------------------
create table public.self_employment_details (
  income_id                 uuid primary key,
  owner_id                  uuid not null default auth.uid() references auth.users (id) on delete cascade,
  income_type               text not null default 'self_employment' check (income_type = 'self_employment'),
  uses_trading_allowance    boolean not null default false,
  created_at                timestamptz not null default now(),
  updated_at                timestamptz not null default now(),
  foreign key (income_id, owner_id) references public.incomes (id, owner_id) on delete cascade,
  foreign key (income_id, income_type) references public.incomes (id, income_type) on delete cascade on update cascade
);
comment on table public.self_employment_details is 'Self-employment extras (1:1). No row = expenses claimed (amount is profit).';
comment on column public.self_employment_details.uses_trading_allowance is 'No expenses claimed: amount is gross trading income and the trading allowance is deducted instead.';

create index self_employment_details_owner_idx on public.self_employment_details (owner_id);

create trigger self_employment_details_updated_at
  before update on public.self_employment_details
  for each row execute function public.set_updated_at();

alter table public.self_employment_details enable row level security;
revoke all on public.self_employment_details from anon;
create policy self_employment_details_select_own on public.self_employment_details
  for select to authenticated using (owner_id = (select auth.uid()));
create policy self_employment_details_insert_own on public.self_employment_details
  for insert to authenticated with check (owner_id = (select auth.uid()));
create policy self_employment_details_update_own on public.self_employment_details
  for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy self_employment_details_delete_own on public.self_employment_details
  for delete to authenticated using (owner_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- save_income: create (p_id null) or update an income and its details in one
-- transaction. p_income holds the incomes columns (snake_case); p_details the
-- detail columns for the income's type, or null for none (defaults apply).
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
    else
      raise exception using errcode = 'check_violation', message = 'This type of income has no details.';
    end if;
  end if;

  return inc;
end;
$$;

comment on function public.save_income(uuid, jsonb, jsonb)
  is 'Creates or updates an income and its type''s details atomically. Runs as the caller (RLS applies).';
revoke execute on function public.save_income(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.save_income(uuid, jsonb, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- clone_case now copies incomes and their details (the guard test requires it).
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

  -- 4. Assumption overrides (FAT-49): the case's, and its copied scenarios'
  -- (new scenario found through cloned_from_scenario_id).
  insert into public.assumption_overrides (scope, case_id, scenario_id, key, from_tax_year, to_tax_year, value, note)
  select o.scope, new_case.id, ns.id, o.key, o.from_tax_year, o.to_tax_year, o.value, o.note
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

  return new_case;
end;
$$;
