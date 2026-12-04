-- FAT-40: Cash flow modeller core tables
-- clients, people, relationships, cases, scenarios
-- Design: docs/cashflow/data-model.md (approved, FAT-139)
--
-- Conventions used throughout (see the design doc, section 2):
--   * uuid keys; owner_id = auth.uid() on every table; RLS "owner only" policies
--   * composite foreign keys (parent_id, owner_id) so a row can never point at
--     another user's parent, and (person_id, client_id) so relationships can
--     only link people in the same household
--   * archived_at instead of hard deletes for these top-level tables
--   * tax years stored as smallint start year (2026 = 2026/27)

-- ---------------------------------------------------------------------------
-- Shared helper: keep updated_at current
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- clients: the household
-- ---------------------------------------------------------------------------
create table public.clients (
  id                uuid primary key default gen_random_uuid(),
  owner_id          uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name              text not null check (length(btrim(name)) > 0),
  adviser_reference text,
  notes             text,
  archived_at       timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (id, owner_id)
);
comment on table public.clients is 'Household, e.g. "Mr & Mrs Smith". Top of the cash flow hierarchy.';

-- ---------------------------------------------------------------------------
-- people: identity facts that don't change between reviews
-- ---------------------------------------------------------------------------
create table public.people (
  id             uuid primary key default gen_random_uuid(),
  owner_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  client_id      uuid not null,
  first_name     text not null check (length(btrim(first_name)) > 0),
  last_name      text,
  date_of_birth  date,
  sex            text check (sex in ('female', 'male')),
  tax_residency  text not null default 'ruk' check (tax_residency in ('ruk', 'scotland', 'wales')),
  is_client      boolean not null default false,
  date_of_death  date,
  notes          text,
  archived_at    timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (id, owner_id),
  unique (id, client_id),
  foreign key (client_id, owner_id) references public.clients (id, owner_id) on delete cascade,
  -- anyone modelled for tax/income needs DOB and sex (age, State Pension age, life expectancy)
  constraint people_client_needs_dob_and_sex check (not is_client or (date_of_birth is not null and sex is not null)),
  constraint people_death_after_birth check (date_of_death is null or date_of_birth is null or date_of_death >= date_of_birth)
);
comment on table public.people is 'People in a household: clients (modelled), children, beneficiaries, contacts, and anyone already deceased (e.g. a late spouse whose NRB may transfer).';
comment on column public.people.sex is 'Used for ONS life expectancy and State Pension age tables.';
comment on column public.people.tax_residency is 'Current income tax residency. Wales currently uses rUK rates.';

-- ---------------------------------------------------------------------------
-- relationships: person IS THE relationship_type OF related_person
-- ---------------------------------------------------------------------------
create table public.relationships (
  id                 uuid primary key default gen_random_uuid(),
  owner_id           uuid not null default auth.uid() references auth.users (id) on delete cascade,
  client_id          uuid not null,
  person_id          uuid not null,
  related_person_id  uuid not null,
  relationship_type  text not null check (relationship_type in (
                       'spouse', 'civil_partner', 'cohabiting_partner',
                       'child', 'stepchild', 'grandchild', 'parent', 'sibling',
                       'other_relative', 'financial_dependant',
                       'executor', 'trustee', 'attorney', 'other')),
  start_date         date,
  end_date           date,
  notes              text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  foreign key (client_id, owner_id) references public.clients (id, owner_id) on delete cascade,
  -- both people must belong to this household
  foreign key (person_id, client_id) references public.people (id, client_id) on delete cascade,
  foreign key (related_person_id, client_id) references public.people (id, client_id) on delete cascade,
  constraint relationships_not_self check (person_id <> related_person_id),
  constraint relationships_dates check (end_date is null or start_date is null or end_date >= start_date),
  unique (person_id, related_person_id, relationship_type)
);
comment on table public.relationships is 'Directional: person_id IS THE relationship_type OF related_person_id. Spouse/civil/cohabiting partner are symmetric and stored once.';

-- symmetric relationships stored once regardless of direction
create unique index relationships_symmetric_once
  on public.relationships (least(person_id, related_person_id), greatest(person_id, related_person_id), relationship_type)
  where relationship_type in ('spouse', 'civil_partner', 'cohabiting_partner');

-- ---------------------------------------------------------------------------
-- cases: one dated fact-find, e.g. "Model 2026"
-- ---------------------------------------------------------------------------
create table public.cases (
  id                   uuid primary key default gen_random_uuid(),
  owner_id             uuid not null default auth.uid() references auth.users (id) on delete cascade,
  client_id            uuid not null,
  name                 text not null check (length(btrim(name)) > 0),
  valuation_date       date not null,
  start_tax_year       smallint not null check (start_tax_year between 2000 and 2100),
  status               text not null default 'draft' check (status in ('draft', 'active', 'archived')),
  cloned_from_case_id  uuid,
  notes                text,
  archived_at          timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  unique (id, owner_id),
  foreign key (client_id, owner_id) references public.clients (id, owner_id) on delete cascade,
  foreign key (cloned_from_case_id, owner_id) references public.cases (id, owner_id) on delete set null (cloned_from_case_id)
);
comment on table public.cases is 'A dated fact-find. Holds the facts; scenarios inside it vary decisions only. Cloned to start a new review.';
comment on column public.cases.start_tax_year is 'First projected tax year as its start year: 2026 = 2026/27.';

-- ---------------------------------------------------------------------------
-- scenarios: decision sets inside a case
-- ---------------------------------------------------------------------------
create table public.scenarios (
  id                       uuid primary key default gen_random_uuid(),
  owner_id                 uuid not null default auth.uid() references auth.users (id) on delete cascade,
  case_id                  uuid not null,
  name                     text not null check (length(btrim(name)) > 0),
  is_base                  boolean not null default false,
  description              text,
  sort_order               smallint not null default 0,
  cloned_from_scenario_id  uuid,
  archived_at              timestamptz,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  unique (id, owner_id),
  foreign key (case_id, owner_id) references public.cases (id, owner_id) on delete cascade,
  foreign key (cloned_from_scenario_id, owner_id) references public.scenarios (id, owner_id) on delete set null (cloned_from_scenario_id)
);
comment on table public.scenarios is 'Decision sets within a case (funding strategy, events, assumption overrides). Never change case facts.';

-- at most one live base scenario per case
create unique index scenarios_one_base_per_case
  on public.scenarios (case_id)
  where is_base and archived_at is null;

-- ---------------------------------------------------------------------------
-- Indexes for foreign keys and RLS (owner_id)
-- ---------------------------------------------------------------------------
create index clients_owner_idx        on public.clients (owner_id);
create index people_owner_idx         on public.people (owner_id);
create index people_client_idx        on public.people (client_id);
create index relationships_owner_idx  on public.relationships (owner_id);
create index relationships_client_idx on public.relationships (client_id);
create index relationships_person_idx on public.relationships (person_id);
create index relationships_related_idx on public.relationships (related_person_id);
create index cases_owner_idx          on public.cases (owner_id);
create index cases_client_idx         on public.cases (client_id);
create index cases_cloned_from_idx    on public.cases (cloned_from_case_id);
create index scenarios_owner_idx      on public.scenarios (owner_id);
create index scenarios_case_idx       on public.scenarios (case_id);
create index scenarios_cloned_from_idx on public.scenarios (cloned_from_scenario_id);

-- ---------------------------------------------------------------------------
-- updated_at triggers
-- ---------------------------------------------------------------------------
create trigger clients_updated_at       before update on public.clients       for each row execute function public.set_updated_at();
create trigger people_updated_at        before update on public.people        for each row execute function public.set_updated_at();
create trigger relationships_updated_at before update on public.relationships for each row execute function public.set_updated_at();
create trigger cases_updated_at         before update on public.cases         for each row execute function public.set_updated_at();
create trigger scenarios_updated_at     before update on public.scenarios     for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Row-level security: a signed-in user sees and changes only their own rows.
-- anon (signed-out) has no access at all.
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['clients', 'people', 'relationships', 'cases', 'scenarios'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format(
      'create policy %I on public.%I for select to authenticated using (owner_id = (select auth.uid()))',
      t || '_select_own', t);
    execute format(
      'create policy %I on public.%I for insert to authenticated with check (owner_id = (select auth.uid()))',
      t || '_insert_own', t);
    execute format(
      'create policy %I on public.%I for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()))',
      t || '_update_own', t);
    execute format(
      'create policy %I on public.%I for delete to authenticated using (owner_id = (select auth.uid()))',
      t || '_delete_own', t);
  end loop;
end;
$$;
