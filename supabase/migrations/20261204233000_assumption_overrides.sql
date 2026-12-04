-- FAT-49: assumption_overrides. One table for the adviser's own defaults
-- (scope global), case overrides and scenario overrides, for both economic
-- assumptions and tax table figures (design: docs/cashflow/data-model.md 4.3).
--
-- Only overrides are stored: the shipped tax tables and economic defaults live
-- in code (packages/core/src/cashflow/config). Keys and value ranges are
-- checked against the code registry by the app; the database checks the
-- shape (scope, years, key format) and stops overlapping year ranges.
--
-- Years: from_tax_year / to_tax_year are tax years (2026 = 2026/27), inclusive.
-- null from = from the start; null to = open-ended ("fill forward").
-- Precedence (FAT-50): scenario > case > global > shipped defaults.

create extension if not exists btree_gist with schema extensions;

-- scenario overrides name their case too, and must match it
alter table public.scenarios add constraint scenarios_id_case_id_key unique (id, case_id);

create table public.assumption_overrides (
  id             uuid primary key default gen_random_uuid(),
  owner_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  scope          text not null check (scope in ('global', 'case', 'scenario')),
  case_id        uuid,
  scenario_id    uuid,
  key            text not null,
  from_tax_year  smallint,
  to_tax_year    smallint,
  value          numeric(18, 6) not null,
  note           text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),

  constraint assumption_overrides_scope_target check (
    (scope = 'global'   and case_id is null     and scenario_id is null) or
    (scope = 'case'     and case_id is not null and scenario_id is null) or
    (scope = 'scenario' and case_id is not null and scenario_id is not null)
  ),
  constraint assumption_overrides_key_format check (key ~ '^[a-z][A-Za-z0-9]*(\.[a-z][A-Za-z0-9]*)+$' and length(key) <= 100),
  constraint assumption_overrides_years check (
    (from_tax_year is null or from_tax_year between 2000 and 2100) and
    (to_tax_year   is null or to_tax_year   between 2000 and 2100) and
    (from_tax_year is null or to_tax_year is null or from_tax_year <= to_tax_year)
  ),
  constraint assumption_overrides_note_length check (note is null or length(note) <= 500),

  foreign key (case_id, owner_id) references public.cases (id, owner_id) on delete cascade,
  foreign key (scenario_id, case_id) references public.scenarios (id, case_id) on delete cascade,

  -- one value per key, level and year: ranges for the same key at the same level can't overlap
  constraint assumption_overrides_no_overlap exclude using gist (
    owner_id with =,
    scope with =,
    (coalesce(case_id, '00000000-0000-0000-0000-000000000000'::uuid)) with =,
    (coalesce(scenario_id, '00000000-0000-0000-0000-000000000000'::uuid)) with =,
    key with =,
    (int4range(coalesce(from_tax_year, 2000), coalesce(to_tax_year, 2100), '[]')) with &&
  )
);
comment on table public.assumption_overrides is
  'Adviser (global), case and scenario overrides of economic assumptions and tax figures, by tax-year range. Copied by clone_case and duplicate_scenario.';
comment on column public.assumption_overrides.key is 'A key from the config registry in packages/core/src/cashflow/config (validated by the app).';
comment on column public.assumption_overrides.value is 'Rates as fractions (0.02 = 2%), money in £, ages in years, flags 1/0.';

create index assumption_overrides_owner_idx    on public.assumption_overrides (owner_id);
create index assumption_overrides_case_idx     on public.assumption_overrides (case_id);
create index assumption_overrides_scenario_idx on public.assumption_overrides (scenario_id, case_id);

create trigger assumption_overrides_updated_at
  before update on public.assumption_overrides
  for each row execute function public.set_updated_at();

alter table public.assumption_overrides enable row level security;
revoke all on public.assumption_overrides from anon;
create policy assumption_overrides_select_own on public.assumption_overrides
  for select to authenticated using (owner_id = (select auth.uid()));
create policy assumption_overrides_insert_own on public.assumption_overrides
  for insert to authenticated with check (owner_id = (select auth.uid()));
create policy assumption_overrides_update_own on public.assumption_overrides
  for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy assumption_overrides_delete_own on public.assumption_overrides
  for delete to authenticated using (owner_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- clone_case: also copies case and scenario overrides (a one-off snapshot).
-- Scenario overrides follow their scenario's copy; those of scenarios that
-- aren't copied (archived) are left behind.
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

  return new_case;
end;
$$;

-- ---------------------------------------------------------------------------
-- duplicate_scenario: also copies the scenario's overrides.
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

  -- Assumption overrides (FAT-49)
  insert into public.assumption_overrides (scope, case_id, scenario_id, key, from_tax_year, to_tax_year, value, note)
  select 'scenario', o.case_id, new_scenario.id, o.key, o.from_tax_year, o.to_tax_year, o.value, o.note
  from public.assumption_overrides o
  where o.scenario_id = src.id;

  return new_scenario;
end;
$$;
