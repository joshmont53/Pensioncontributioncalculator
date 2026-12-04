-- FAT-48: case_person_profiles. Facts about a person that can differ between
-- reviews (design: docs/cashflow/data-model.md, decision D4). One row per
-- person per case, created when something is overridden. Starts with
-- age_at_death; later phases add columns (LSA used, protections, losses b/f...).
--
-- age_at_death: the person is assumed to die in the tax year in which they
-- reach this age. null = use the ONS cohort default (computed in the app from
-- date of birth, sex and the case's valuation date). Scenario-level changes
-- come with the Phase 8 "death" event.

-- cases need (id, client_id) as a key so a profile can't mix a case from one
-- household with a person from another
alter table public.cases add constraint cases_id_client_id_key unique (id, client_id);

create table public.case_person_profiles (
  id            uuid primary key default gen_random_uuid(),
  owner_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  case_id       uuid not null,
  client_id     uuid not null,
  person_id     uuid not null,
  age_at_death  smallint check (age_at_death between 1 and 125),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (case_id, person_id),
  foreign key (case_id, owner_id) references public.cases (id, owner_id) on delete cascade,
  -- the person and the case belong to the same household
  foreign key (case_id, client_id) references public.cases (id, client_id) on delete cascade,
  foreign key (person_id, client_id) references public.people (id, client_id) on delete cascade
);
comment on table public.case_person_profiles is 'Per-case facts about a person that change between reviews (life expectancy first). Copied by clone_case.';
comment on column public.case_person_profiles.age_at_death is 'Dies in the tax year in which they reach this age. null = ONS cohort default.';

create index case_person_profiles_owner_idx  on public.case_person_profiles (owner_id);
create index case_person_profiles_person_idx on public.case_person_profiles (person_id);
create index case_person_profiles_client_idx on public.case_person_profiles (case_id, client_id);

create trigger case_person_profiles_updated_at
  before update on public.case_person_profiles
  for each row execute function public.set_updated_at();

alter table public.case_person_profiles enable row level security;
revoke all on public.case_person_profiles from anon;
create policy case_person_profiles_select_own on public.case_person_profiles
  for select to authenticated using (owner_id = (select auth.uid()));
create policy case_person_profiles_insert_own on public.case_person_profiles
  for insert to authenticated with check (owner_id = (select auth.uid()));
create policy case_person_profiles_update_own on public.case_person_profiles
  for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy case_person_profiles_delete_own on public.case_person_profiles
  for delete to authenticated using (owner_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- clone_case now copies case_person_profiles (the guard test requires it).
-- People belong to the household, not the case, so person_id is unchanged.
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

  return new_case;
end;
$$;
