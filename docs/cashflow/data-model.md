# Cash Flow Modeller: Target Data Model

**Ticket:** FAT-139 (Phase 0, story FAT-17) · **Epic:** FAT-16 · **Status:** approved (decisions D1–D6 accepted) · **Date:** 4 Dec 2026

This is the full target design for the cash flow modeller's database. It is built **in stages**: Phase 0 creates only the core tables (section 4.1). Each later phase adds its own tables in a new migration when the engine needs them. The "Phase" column in section 6 shows when each table appears.

The starting point was `cashflow_db_schema.xlsx` (attached to FAT-16), corrected by the analysis in the epic (items #25–#30) and the decisions recorded in the FAT-16 comments. Section 7 maps every Excel table to its replacement.

---

## 1. Principles

1. **The database stores inputs only.** Projections, tax figures, drawdowns and IHT results are always recalculated by the engine (`packages/core/src/cashflow`), so stored results can never go stale. The Excel's `Generated*` tables are dropped.
2. **Facts belong to a Case, decisions belong to a Scenario.** Everything describing the client's position (income, spending, assets, liabilities, policies) hangs off `case_id`. Scenarios hold only decisions (funding strategy, events such as "take max TFC at 60") and assumption overrides. Changing a scenario can never change the facts.
3. **Cases are the version history.** A new review is a cloned case ("Model 2027" from "Model 2026"). Facts inside a case are edited in place.
4. **People are referenced by `person_id`, never by name.** Shared ownership is always an explicit share table, never a "Joint" string.
5. **Security lives in the database.** Every user-data table has `owner_id` and row-level security. The browser talks to Postgres directly, so app code is never the only safeguard.
6. **Strict relational design.** Proper columns, foreign keys and check constraints. Asset subtypes use one-to-one detail tables (agreed option (a)). JSONB is used in only one place, scenario event parameters, explained in section 4.6.

## 2. Conventions

| Topic | Convention |
|---|---|
| Keys | `id uuid primary key default gen_random_uuid()` |
| Ownership | `owner_id uuid not null default auth.uid() references auth.users`, on **every** user-data table (including children) so every RLS policy is the same simple check |
| RLS | Enabled on every table. Policy for select/insert/update/delete: `owner_id = auth.uid()`. Reference tables (e.g. `asset_types`) are read-only to any signed-in user |
| Cross-owner integrity | Parents have `unique (id, owner_id)`. Children reference `(parent_id, owner_id)` with a **composite foreign key**, so a row can never point at another user's parent |
| Timestamps | `created_at timestamptz not null default now()`, `updated_at` maintained by a shared trigger |
| Deletion | `clients`, `people`, `cases`, `scenarios` are archived (`archived_at timestamptz`). Rows *inside* a case or scenario are hard-deleted (`on delete cascade` from the case or scenario), because a cloned case is the history |
| Money | `numeric(14,2)` (to £1 trillion, in pence) |
| Rates | Decimal fractions, `numeric(9,6)`, so 2.5% is **0.025** (the Excel mixes 2.5 and 0.025) |
| Shares | `numeric(7,6)` between 0 and 1 (0.5 = 50%) |
| Tax years | `smallint` holding the **start year**: `2026` means 2026/27. Columns end in `_tax_year`. Shown as "2026/27" in the UI (see decision D1) |
| Ages | `smallint`. Ages are in completed years on 6 April of the tax year |
| Enum-like values | `text` plus a `check (col in (...))` constraint (easier to extend than Postgres enums). Codes are lower snake_case, e.g. `buy_to_let` |
| Frequencies | `check (frequency in ('weekly','monthly','quarterly','semi_annual','annual','one_off'))` |
| Escalation | `escalation_type check in ('none','cpi','rpi','earnings','salary','fixed')` + `escalation_rate numeric(9,6)` (only for `fixed`); "from assumption" is the default |
| Naming | snake_case, plural table names, `<thing>_id` for foreign keys |
| Precision | The engine calculates at full precision; rounding happens only for display. Golden tests compare to the penny |

**Consistency rules a single foreign key can't express** (enforced by triggers, and covered by tests):
- A person used inside a case (owner, contributor, beneficiary) must belong to that case's client.
- Ownership and spending shares for one row must total exactly 1.0 (a deferred constraint trigger, so a full set can be written in one transaction).
- Only one base scenario per case (a partial unique index).

## 3. Entity relationship overview

### 3.1 Core, people and configuration

```mermaid
erDiagram
    CLIENTS ||--o{ PEOPLE : "has"
    CLIENTS ||--o{ RELATIONSHIPS : "has"
    PEOPLE ||--o{ RELATIONSHIPS : "person / related person"
    CLIENTS ||--o{ CASES : "has"
    CASES ||--o{ CASE_PERSON_PROFILES : "per modelled person"
    PEOPLE ||--o{ CASE_PERSON_PROFILES : "profiled in"
    CASES ||--o{ SCENARIOS : "has"
    CASES ||--o{ CASES : "cloned from"
    SCENARIOS ||--o| FUNDING_STRATEGIES : "has"
    SCENARIOS ||--o{ SCENARIO_EVENTS : "decisions"
    SCENARIOS ||--o{ FUNDING_PRIORITY_OVERRIDES : "custom order"
    CASES ||--o{ ASSUMPTION_OVERRIDES : "case scope"
    SCENARIOS ||--o{ ASSUMPTION_OVERRIDES : "scenario scope"
```

### 3.2 Case facts

```mermaid
erDiagram
    CASES ||--o{ INCOMES : ""
    INCOMES ||--o| EMPLOYMENT_DETAILS : "1:1"
    INCOMES ||--o| RENTAL_DETAILS : "1:1"
    CASES ||--o{ OUTGOINGS : ""
    OUTGOINGS ||--o{ OUTGOING_SHARES : "split"
    OUTGOINGS ||--o| GIFT_DETAILS : "1:1"
    CASES ||--o{ CONTRIBUTIONS : ""
    CASES ||--o{ ASSETS : ""
    ASSETS ||--o{ ASSET_OWNERSHIP : "shares"
    ASSETS ||--o| PROPERTY_DETAILS : "1:1"
    ASSETS ||--o| CASH_DETAILS : "1:1"
    ASSETS ||--o| INVESTMENT_DETAILS : "1:1"
    ASSETS ||--o| DC_PENSION_DETAILS : "1:1"
    ASSETS ||--o| BUSINESS_DETAILS : "1:1"
    ASSETS ||--o| TANGIBLE_DETAILS : "1:1"
    ASSETS ||--o{ BOND_PREMIUMS : "bonds"
    ASSETS ||--o{ SUBSCRIPTION_LOTS : "VCT/EIS/SEIS"
    ASSETS ||--o| ASSET_IHT_DETAILS : "1:1"
    CONTRIBUTIONS }o--|| ASSETS : "into"
    CONTRIBUTIONS }o--o| INCOMES : "from employment"
    RENTAL_DETAILS }o--|| ASSETS : "property"
    CASES ||--o{ DB_PENSIONS : ""
    CASES ||--o{ ANNUITIES : ""
    CASES ||--o{ STATE_PENSIONS : ""
    CASES ||--o{ LIABILITIES : ""
    LIABILITIES ||--o{ LIABILITY_OWNERSHIP : "shares"
    LIABILITIES }o--o| ASSETS : "secured on / offset"
    CASES ||--o{ STUDENT_LOANS : ""
    CASES ||--o{ PENSION_INPUT_HISTORY : "carry-forward"
```

### 3.3 Protection, estate and IHT

```mermaid
erDiagram
    CASES ||--o{ PROTECTION_POLICIES : ""
    PROTECTION_POLICIES ||--o{ POLICY_LIVES : "lives assured / owners"
    CASES ||--o{ BENEFICIARY_NOMINATIONS : ""
    BENEFICIARY_NOMINATIONS }o--o| ASSETS : "for asset"
    BENEFICIARY_NOMINATIONS }o--o| PROTECTION_POLICIES : "for policy"
    CASES ||--o{ ESTATE_DISTRIBUTIONS : "will / default"
    CASES ||--o{ LIFETIME_GIFTS : ""
```

Every case-fact table also has `owner_id` and a composite foreign key to `cases (id, owner_id)`. These are left out of the diagrams to keep them readable.

---

## 4. Tables

Common columns (`id`, `owner_id`, `created_at`, `updated_at`) are not repeated below.

### 4.1 Core: **Phase 0** (FAT-40)

**`clients`**: the household.
| Column | Type | Notes |
|---|---|---|
| name | text not null | e.g. "Mr & Mrs Smith" |
| adviser_reference | text | |
| notes | text | |
| archived_at | timestamptz | |

**`people`**: identity facts that don't change between reviews.
| Column | Type | Notes |
|---|---|---|
| client_id | uuid not null | composite FK → clients |
| first_name / last_name | text | first_name not null |
| date_of_birth | date | required when is_client (DB check `people_client_needs_dob_and_sex`); nullable for children and contacts |
| sex | text check in ('female','male') | for ONS life expectancy and State Pension age tables; required when is_client, nullable for contacts |
| tax_residency | text not null default 'ruk' check in ('ruk','scotland','wales') | current residency; Wales currently uses rUK rates but is kept separate in case that changes |
| is_client | boolean not null default false | modelled for tax and income |
| date_of_death | date | for a person who has already died, e.g. a late spouse whose unused NRB/RNRB can transfer |
| notes | text | |
| archived_at | timestamptz | |

**At most two current clients per household** (trigger `people_max_two_clients`, FAT-45): the engine models a single person or a couple. Archived people don't count; restoring one is checked.

Roles other than "client" are **not stored**. The person card works them out (`householdRoles()` in `@calc/core/cashflow`): partner, child (child or stepchild of a client), grandchild, dependant (a `financial_dependant` relationship), deceased (`date_of_death`), otherwise contact. Beneficiaries come from `beneficiary_nominations` in Phase 8.

Dropped from the Excel: `display_name` and `is_minor` (calculated from other fields), `is_primary_client` (not needed: no calculation depends on a "lead" client), `relationship_to_lead` (duplicated `relationships`), and the free-text gender list (replaced by `sex`).

**`relationships`**: directional: *person* **is the** *type* **of** *related_person*.
| Column | Type | Notes |
|---|---|---|
| client_id | uuid not null | |
| person_id / related_person_id | uuid not null | FKs → people; `check (person_id <> related_person_id)` |
| relationship_type | text check | spouse, civil_partner, cohabiting_partner, child, stepchild, grandchild, parent, sibling, other_relative, financial_dependant, executor, trustee, attorney, other |
| start_date / end_date | date | e.g. marriage date (end_date for divorce or death) |
| notes | text | |

The symmetric types (spouse, civil partner, cohabiting) are stored once, enforced by a unique index on `(least(person_id, related_person_id), greatest(...), relationship_type)`. "Married / civil partners" drives the spouse exemption and the transferable NRB. "Child, stepchild, grandchild" drives "direct descendant" for the RNRB.

Household rules enforced by trigger `relationships_rules` (FAT-45, migration `20261204220517_household_rules.sql`, tests `supabase/tests/household_rules.sql`):
- **`relationships_one_current_partner`**: a person has at most one current spouse, civil partner or cohabiting partner (one with no `end_date`). Ended partnerships are unlimited.
- **`relationships_one_parent_child_per_pair`**: only one parent/child row per pair of people. "Ann is the parent of Ben" is the same fact as "Ben is the child of Ann", and contradicts "Ben is the parent of Ann".

The forms check the same rules first, with names in the message (`relationshipIssues()` and `clientLimitIssue()` in `packages/core/src/cashflow/household.ts`). `currentPartner()` finds a person's current partner on a date; Phase 8 uses it for default beneficiaries (only spouse and civil partner count as spouses for tax).

**`cases`**: one fact-find, e.g. "Model 2026".
| Column | Type | Notes |
|---|---|---|
| client_id | uuid not null | |
| name | text not null | |
| valuation_date | date not null | the date the values are as at |
| start_tax_year | smallint not null | first projected year, usually the tax year containing valuation_date |
| status | text check in ('draft','active','archived') | |
| cloned_from_case_id | uuid | self-FK |
| notes | text | |
| archived_at | timestamptz | |

**`scenarios`**
| Column | Type | Notes |
|---|---|---|
| case_id | uuid not null | |
| name | text not null | "Base case", "Retire at 60" |
| is_base | boolean not null default false | partial unique index `(case_id) where is_base` |
| description | text | |
| sort_order | smallint | |
| cloned_from_scenario_id | uuid | self-FK |
| archived_at | timestamptz | |

**Scenario rules (FAT-47,** migration `20261204224310_scenario_rules.sql`, tests `supabase/tests/scenario_rules.sql`**):**
- **`scenarios_one_current_base`**: every case always has exactly one current (not archived) base scenario, so the base can't be archived, deleted or un-based. A constraint trigger on `scenarios` (deferrable, initially immediate) plus one on `cases` inserts (initially deferred, so `create_case` and `clone_case` can insert the case before its base).
- **`scenarios_unique_name_per_case`**: unique index on `(case_id, lower(btrim(name)))` for current scenarios.
- **`set_base_scenario(scenario_id)`** moves the base flag atomically (it defers the base check for its two-step switch). An archived scenario can't become the base. The base flag is not in the create or update schemas.
- **`duplicate_scenario(source_id, name)`** copies a scenario (never as the base, at the end, recording `cloned_from_scenario_id`) and, from Phase 6, its decisions. The guard test checks every table with a `scenario_id` is copied by both `duplicate_scenario` and `clone_case`.
- Reordering scenarios is deferred to Phase 7 (FAT-34), with the comparison view. Until then new scenarios go at the end (`sort_order` = last + 1) and the base is listed first.

**`create_case(client_id, name, valuation_date, start_tax_year, notes?, base_scenario_name = 'Base')`** (FAT-41): a `security invoker` function that inserts the case and its Base scenario in one transaction, so a case never exists without a Base scenario. RLS applies as for direct inserts; `anon` cannot execute it. The app calls it through the repository (`cases.create`), which defaults `start_tax_year` to the tax year containing `valuation_date`.

**App access** (FAT-41): the UI never queries tables directly. `src/app/cashflow/data/repository.ts` validates input with the shared Zod schemas in `@calc/core/cashflow`, converts camelCase ↔ snake_case, and turns database errors into plain-English `RepositoryError`s. `driftCheck.ts` makes `pnpm typecheck:cashflow` fail if a schema and its table stop matching.

### 4.2 Per-person case facts: **Phase 1** (life expectancy), extended in Phases 3b, 3e, 3h, 4 and 8

**`case_person_profiles`**: facts about a person that change between reviews. One row per modelled person per case.
| Column | Type | Phase | Notes |
|---|---|---|---|
| case_id, person_id | uuid not null | 1 | unique together |
| age_at_death | smallint | 1 | null means use the ONS default for DOB and sex. Scenarios can override (the `death` event) |
| lsa_used | numeric(14,2) not null default 0, ≥ 0 | 3b | Lump Sum Allowance used before the case's first year (FAT-69, built) |
| lsdba_used | numeric(14,2) not null default 0, ≥ 0 | 3b | Lump Sum and Death Benefit Allowance used before then (FAT-69, built) |
| pension_protection | text not null default 'none', check in ('none','fp2012','fp2014','fp2016','ip2014','ip2016','primary','enhanced','other') | 3b | FAT-69, built |
| protected_amount | numeric(14,2) > 0 | 3b | individual protection only: the protected amount on the certificate (FAT-69, built) |
| protected_lsa, protected_lsdba | numeric(14,2) > 0 | 3b | primary, enhanced and other only: both allowances from the certificate, LSDBA ≥ LSA (FAT-69, built) |
| mpaa_triggered_on | date, ≥ 2015-04-06 | 3b | if triggered before the model (FAT-70, built) |
| small_pots_taken | smallint not null default 0, 0 to 3 | 3b | personal small pot lump sums taken before the case (FAT-160, built) |
| section24_finance_costs_bf | numeric(14,2) default 0 | 3e | unused finance costs brought forward |
| capital_losses_bf | numeric(14,2) default 0 | 3h | |
| nrb_used_by_late_spouse_pct / rnrb_used_by_late_spouse_pct | numeric(7,6) | 8 | only if the person's spouse has already died |

**As built (FAT-48,** migration `20261204230123_case_person_profiles.sql`, tests `supabase/tests/case_person_profiles.sql`**):**
- Columns so far: `id`, `owner_id`, `case_id`, `client_id`, `person_id`, `age_at_death` (1 to 125, null = ONS default), timestamps. Later phases add the other columns above.
- `client_id` is carried so composite foreign keys `(case_id, client_id) → cases` and `(person_id, client_id) → people` stop a profile mixing a case from one household with a person from another (`cases` gained `unique (id, client_id)` for this). Deleting the case or the person removes the profile.
- A row is created only when something is overridden; the app upserts on `(case_id, person_id)` (`profiles.setAgeAtDeath`). "Use ONS default" sets `age_at_death` back to null.
- `clone_case` copies the profiles (same `person_id`), so a cloned case keeps its overrides and they can then change independently.

**As built (FAT-69,** migration `20261207030000_lump_sum_allowances.sql`, tests `supabase/tests/lump_sum_allowances.sql`**):**
- The lump sum allowance columns above. `case_person_profiles_protection_figures` makes each protection carry exactly the figures it uses: individual protection the protected amount; primary, enhanced and other both allowances (LSDBA at least the LSA); fixed protection and none, no figures. `clone_case` copies them.
- The app upserts only these columns on `(case_id, person_id)` (`profiles.setPensionAllowances`), so the age at death is kept, and the age at death upsert keeps them.
- **The engine** (`packages/core/src/cashflow/lumpSumAllowance/`): each person's allowances are the standard ones (settings `pensions.lumpSumAllowance` and `pensions.lumpSumDeathBenefitAllowance`, for the year) unless a protection sets them: fixed protection 2012/2014/2016 £450,000 and £1,800,000 / £375,000 and £1,500,000 / £312,500 and £1,250,000; individual protection 2014/2016 a quarter of the protected amount up to £375,000 / £312,500, and the protected amount up to £1,500,000 / £1,250,000; primary, enhanced and other from the certificate. A protection never lowers them below the standard ones. These figures are statutory data with their sources in `lumpSumAllowance/rules.ts`.
- Every tax-free lump sum uses the same amount of both allowances, so the most still available is the lower of what's left of each, starting from what was used before the model. A person's pensions use it in date order: DC withdrawals at the start of the year (pots in the order they were added), then DB tax-free cash at each scheme's start date.
- Over the allowance: tax-free cash on crystallising is cut to what's left and the rest of the amount goes into drawdown (none when nothing's left); an UFPLS is taxed on the part of its tax-free quarter not covered; a DB scheme's tax-free cash is cut to what's left, so less pension is given up. Each is explained on its lines, with a warning the first time, and a "Lump Sum Allowance" note in each year tax-free cash is paid says what's used and left.
- No UFPLS for someone with primary or enhanced protection whose protected lump sum is over £375,000 (PTM063300): their UFPLS plans aren't used, with a warning.
- **MPAA trigger (FAT-70,** migration `20261207040000_mpaa_trigger.sql`**):** `mpaa_triggered_on` (null: not triggered before the model), saved with the allowances and copied by `clone_case`. The engine (`dcPension/mpaa.ts`) sets `PersonYear.mpaa` ({ triggeredOn, how }) from the tax year it applies: from the profile date, or from 6 April of the first year a DC withdrawal pays drawdown income or an UFPLS (HMRC PTM056520), with a "Triggers the MPAA" event and a warning. Tax-free cash alone, the State Pension, DB pensions and annuities don't trigger it; small pot lump sums aren't modelled yet (FAT-160). Phase 4 checks contributions against it; nothing is stored.
- Not modelled: transitional tax-free amount certificates (enter the certificate's figure as the amount used), scheme-specific tax-free cash above the allowance, and lump sum death benefits (Phase 8).

**Life expectancy and the year axis (FAT-48,** `packages/core/src/cashflow/lifeExpectancy/`, `timeline.ts`**):**
- **Default:** ONS *Expectation of life, principal projection, UK*, 2024-based, **cohort** eₓ (published 15 May 2026), embedded as `onsCohort.ts`, years 2024 to 2060 and exact ages 0 to 100, generated by `scripts/cashflow/ons_cohort_life_tables.py` from the ONS workbook (`ukppp24ex.xlsx`). Source: https://www.ons.gov.uk/peoplepopulationandcommunity/birthsdeathsandmarriages/lifeexpectancies/datasets/expectationoflifeprincipalprojectionunitedkingdom. When ONS publishes a new edition, rerun the script and update the sample-figure tests.
- **Method:** exact age on the case's valuation date (interpolated linearly between whole ages); table year = the valuation date's calendar year, kept within 2024 to 2060; from age 100 the age-100 figure. Age at death = round(exact age + eₓ). Needs date of birth and sex.
- **Death convention:** a person dies in the tax year in which they reach their age at death (a 29 February birthday counts as 1 March in non-leap years). The lowest allowed override is the age reached in the first projected tax year.
- **Axis:** tax years from the case's start tax year to the last client's final year. Ages are shown on 6 April for every living person with a date of birth; only clients set the length. Scenario-level changes come with the Phase 8 `death` event.

**`client_opens` (FAT-152, Phase 2b):** when the adviser last opened each household, for the Clients table and Home's "Recently opened".

| Column | Type | Notes |
|---|---|---|
| client_id | uuid PK | FK `(client_id, owner_id)` → `clients(id, owner_id)`, on delete cascade |
| owner_id | uuid | default `auth.uid()` |
| last_opened_at | timestamptz | default `now()` (the database clock) |

- One row per client, written only by `mark_client_opened(p_client_id)` (security invoker, so RLS applies): insert, or on conflict set `last_opened_at = now()`. Opening a client never touches the `clients` row, so its `updated_at` still means "last edited".
- RLS: the owner can select, insert and update; no delete (rows go with the client). anon has no access. Index on `(owner_id, last_opened_at desc)`.
- Not case data: `clone_case()` ignores it.

### 4.3 Configuration: **Phase 1b** (FAT-19)

**`assumption_overrides`**: one table for adviser defaults, case overrides and scenario overrides, for both economic assumptions and tax figures.
| Column | Type | Notes |
|---|---|---|
| scope | text check in ('global','case','scenario') | |
| case_id | uuid | required when scope = case |
| scenario_id | uuid | required when scope = scenario |
| key | text not null | from the config key registry in `packages/core` (e.g. `cpi`, `salary_growth`, `income_tax.personal_allowance`) |
| from_tax_year | smallint | null = applies to all years |
| to_tax_year | smallint | null = open-ended. A single-year override has `from = to`; "fill forward" has `from = X, to = null` |
| value | numeric(18,6) not null | |
| note | text | e.g. "Autumn Budget 2027 announcement" |

A check constraint ties `scope` to which FK is set. Overlapping ranges for the same scope and key are rejected (exclusion constraint on an `int4range`). Keys are validated against the code registry (with Zod) rather than a database table, because the registry is versioned with the engine. Precedence is resolved in the engine (scenario per-year → scenario → case per-year → case → global → shipped tables).

The shipped tax tables live in code (`packages/core/src/cashflow/taxTables`), not the database. They are versioned, tested and sourced alongside the engine that uses them, and this table only holds *overrides*.

**As built (FAT-49,** migration `20261204233000_assumption_overrides.sql`, tests `supabase/tests/assumption_overrides.sql`**):**
- Columns as above plus `owner_id`, `id` and timestamps. `value` is `numeric(18,6)`: rates as fractions, money in £, ages in years, flags 1/0. `note` up to 500 characters.
- `assumption_overrides_scope_target`: global has no case or scenario; case has a case only; scenario has both, and composite FK `(scenario_id, case_id) → scenarios (id, case_id)` (new unique key on `scenarios`) makes them agree. Deleting the case or scenario removes its overrides; global ones belong to the adviser.
- `assumption_overrides_no_overlap`: exclusion constraint (`btree_gist`) on owner, scope, case, scenario, key and `int4range(from, to)` with nulls as 2000 and 2100, so one setting has at most one override per level per year. Errors as "This setting already has an override at this level covering some of those years."
- `assumption_overrides_key_format`, `assumption_overrides_years` (2000 to 2100, from ≤ to). Which keys exist, and their ranges, is checked by the app against the **config registry** (`packages/core/src/cashflow/config`): every tax table key plus ten economic assumptions. The full list is generated into [config-keys.md](config-keys.md) (`pnpm docs:config-keys`).
- Default economic assumptions (agreed 2026-12-04): CPI 2%; RPI 3% to 2029/30 then the same as CPI; average earnings and salary growth 3.5%; investment and pension returns 5%; cash, property and rental growth 3%; business value growth 2%. The tax tables' uprating reads these, so there is one copy of each number.
- `clone_case` copies case overrides and the overrides of the scenarios it copies (archived scenarios' are left behind); `duplicate_scenario` copies a scenario's overrides. Both are one-off snapshots: later edits don't flow between copies.
- Repository: `overrides.listGlobal`, `listForCase` (global + case + scenario rows, for the FAT-50 resolver), `create`, `update` (a new value is checked against the stored key's range), `delete`.

**Resolver (FAT-50,** `packages/core/src/cashflow/config/resolve.ts`**):** `resolveConfig({ fromYear, toYear, overrides, caseId, scenarioId, levels? })` returns every setting for each tax year (from 2026/27) with its source.
- Priority: scenario override > case override > adviser default > shipped tax tables / economic defaults. At most one override per level covers a year (the no-overlap rule), so "per-year" and "all-years" overrides at one level never compete.
- Overrides join the year-by-year chain while they run: projected tax figures carry on from an overridden value. **An override ends at its last year (FAT-147):** afterwards every figure goes back to what it would have been without it, whether published or projected, so "2027/28 only" means only that year. Lasting changes are entered "from this year onwards". Uprating rules still rise from the actual previous figure, and one-year CPI, RPI or earnings changes still last in the figures that rise with them; sums (e.g. NI UEL = PA + basic rate limit) follow their parts unless overridden themselves; CPI, RPI, earnings and the triple lock minimum (now a setting, `economic.tripleLockMinimum`, 2.5%) drive uprating, and RPI's "same as CPI" follows an overridden CPI.
- Rows for other cases or scenarios are skipped; rows that apply but can't be used (unknown setting, value out of range) are returned in `ignored`. Yes/no settings stored as 1/0 come back as booleans.
- `inheritedLevels(level)` gives what a level falls back to, so "reset" (deleting an override) and the panel's "inherited" value use the same code. `describeSource()` gives labels such as "Case override, 2027/28 only (note)", "Scenario override from 2031/32", "Adviser default, all years", "Legislated: <source>", "Projected: CPI", "Default: Bank of England inflation target".

**Settings panel, simple view (FAT-51):** adviser defaults at `/cash-flow/settings`; case and scenario overrides on each scenario's **Assumptions** tab (level switch: This case / This scenario), alongside life expectancy. Each setting shows its value for a chosen tax year, where it comes from ("Inherited: …" when from a lower level), "Changes in later years" when it does, and this level's own overrides with Edit/Remove. Overrides apply to all years, from a tax year onwards, or one tax year (start-and-end ranges come with the year-by-year grid, FAT-52). Rates are typed in %. Unusable rows are listed with Remove. The default funding strategy and surplus destination moved to Phases 6 and 5 (FAT-33, FAT-32).

**Year-by-year grid (FAT-52,** migration `20261205000000_paint_assumption_overrides.sql`, tests `supabase/tests/paint_overrides.sql`**):** a "Simple / Year by year" switch on the settings panel. Rows are 10 to 50 tax years; columns are settings (filter by group, or "Only overridden"; "All settings" adds a group header row). Cells overridden at this level are highlighted, those overridden at a lower level shaded, and each has its source as a tooltip. A cell's editor offers **This year only** (the following years are unchanged: the editor says what the next year goes back to, or that it rises from the value by an uprating rule; FAT-147), **From this year onwards** (the same value every later year) and, where this level has an override, **Reset this year** / **Reset from this year onwards**.
- `set_assumption_override(scope, case, scenario, key, from, to, value, note)` and `clear_assumption_override(scope, case, scenario, key, from, to)` (security invoker, one transaction) cut the years out of that level's existing rows (splitting a row that runs past them), insert the new value if setting, and join touching rows with the same value and note. Repository: `overrides.set` / `overrides.clear`. The simple view's new overrides use `set` too, so they replace that level's value for those years instead of clashing.

**Uprating rules for £ figures (FAT-145,** migration `20261205010000_uprating_rules.sql`, tests `supabase/tests/uprating_rules.sql`**):** instead of a £ value, an override can say how a £ figure rises each year from a given year, so e.g. "ISA limit rises with CPI from 2028/29" doesn't need a value typed into every year.
- Column `uprate_by`: null = a value override; otherwise `none` (frozen), `cpi`, `rpi`, `earnings`, `tripleLock` or `fixed`. A fixed rule's `value` is its rate a year (−20% to 20%); other rules store 0 (`assumption_overrides_rule_value`). Only £ figures (units gbp and gbpWeekly) can have a rule; checked by the app (`checkOverrideValue`), and rules on other keys are reported as ignored by the resolver.
- `assumption_overrides_no_overlap` now includes `(uprate_by is not null)`, so a level can hold a value and a rule for the same years. `set_assumption_override(…, p_uprate_by)` paints rules (leaving values alone) when `p_uprate_by` is given; `clear_assumption_override(…, p_rules)` clears rules or values. `clone_case` and `duplicate_scenario` copy `uprate_by`.
- Resolution: by level first (scenario > case > adviser default); within a level a value beats a rule. A rule's year = last year's figure × (1 + rate), with the figure's statutory rounding if it has one, else nearest £1 (a year) or 1p (a week). A rule covering published years replaces them (the editors warn which years); a rule can't change the first year (2026/27), as there's nothing to uprate from. Later years rise from a value set inside a rule's years (a rule uses the actual previous figure); after a rule's last year the figure goes back to the path without it (FAT-147); and sums (e.g. NI thresholds tied to the PA) follow their parts.
- UI: the grid cell editor has "Change how it rises from this year" (method, rate for fixed, rounding, the shipped rule, **Apply from this year onwards** / **Remove rule from this year onwards**); cells driven by a rule are shaded blue. The simple view shows each £ figure's shipped rule, and the Override dialog has "Set a value / Change how it rises". Sources read e.g. "Case rule from 2028/29: CPI".

**No hard-coded values (FAT-53):** three test files keep every number in the settings.
- `tests/cashflowConfigSensitivity.test.ts`:
  - every setting is changed at each level (adviser, case, scenario), alone and stacked; the most specific level wins, and out-of-range values are refused or ignored;
  - CPI, RPI, earnings and the triple-lock minimum each move exactly the figures that rise with them, worked out from the table definitions;
  - every £ figure × every uprating method × every level gives the figure worked out in the test (rate and rounding), with the value-beats-rule and first-year cases.
- `packages/core/src/cashflow/config/usage.ts` (`CONFIG_USAGE`) lists, for every setting, the calculations that read it now (`usedBy`) or the phase that will (`planned`). The type requires every setting; each consumer in `CONFIG_CONSUMERS` needs a probe in the sensitivity tests proving that its output changes when a setting it uses changes. **When a phase starts reading a setting, move it to `usedBy` and add the probe.** The list is also shown in [config-keys.md](config-keys.md).
- `tests/cashflowNoHardcodedValues.test.ts` reads the calculation code in `packages/core/src/cashflow`, except the data files (tax tables, sources, economic defaults, ONS life tables). Any number other than 0, 1, 2 and 100 needs `// not-config: <reason>` on its line. A number equal to a published tax figure or an economic default needs `// not-config(not a tax figure): <reason>`.
- `.github/workflows/tests.yml` runs the type check and all tests on every push and pull request. The database tests (`pnpm db:test`) are still run by hand.

**`assumption_presets`** + **`assumption_preset_values`** (Phase 10): named sets (Cautious / Central / Optimistic) applied by copying values into overrides.

### 4.4 Case facts

#### Reference table (global, seeded, read-only)

**`asset_types`**: `code` (pk, e.g. `stocks_shares_isa`), `category`, `label`, `default_growth_key`, `auto_fund_default boolean`, `default_funding_priority smallint`, `sort_order`. This replaces the Excel's free-text asset types and `AssetFundingRules` defaults. Changes ship as migrations.

#### Income: **Phase 2**, extended in 3d and 3e

**`incomes`**
| Column | Type | Notes |
|---|---|---|
| case_id | uuid not null | |
| income_type | text check | employment, self_employment, partnership, company_dividend, rental, other_taxable, other_tax_free, gift_received, inheritance_received, protection_payout (FAT-99). Gifts, inheritances and protection payouts are **capital inflows**: kept out of gross income and tax, paid into the receiver's cash reserve in the year received (`PersonYear.capitalInflows`, `HouseholdYear.capitalInflows`, audit line `{year}:inflow:{incomeId}`); the cash invariant counts them as money in. Migration `20261216000000_protection_payout.sql`; checklist `docs/cashflow/inflow-checklist.md` |
| person_id | uuid | required unless `income_type = 'rental'` (rental is split by the property's ownership) |
| description | text | |
| amount | numeric(14,2) not null | per frequency |
| frequency | text | |
| start_tax_year / end_tax_year | smallint | null start = from the case start year; null end = open-ended (or until retirement or death, via scenario events). A `one_off` is received in a single year |
| escalation_type / escalation_rate | | new incomes default to `salary` (employment), `earnings` (self-employment, partnership), `none` (gifts, inheritances, protection payouts) or `cpi` (the rest); a rate only for `fixed` |
| certainty | text check in ('confirmed','expected','possible') | display only for now: every income is projected whatever its certainty |

Investment yield, savings interest, pension income and engine drawdowns are **not** stored as incomes. They are generated from assets, pensions and scenario decisions.

**`employment_details`** (1:1 with `incomes` where type = employment): `employment_basis` ('paye'), `bonus_amount` (£ a year, escalates with the salary), `is_director boolean`. No row = no bonus, not a director.

**`self_employment_details`** (1:1 where type = self_employment): `uses_trading_allowance boolean`. Off (or no row) = the amount is **profit**; on = no expenses claimed, so the amount is gross trading income and the trading allowance is deducted. Partnership income has no details (the trading allowance can't be used against a partnership share).

Detail tables carry `income_type` with a composite foreign key to `incomes (id, income_type)`, so a detail row can only belong to an income of its type. The app writes an income and its details together through `save_income(p_id, p_income, p_details)`, which also removes old details when the type changes.

Phase 2 decisions (FAT-20): company dividends are stored now and taxed in Phase 3d; employee NI is worked out on annual earnings (exact for directors, a close approximation for others when a bonus is paid).

As built in Phase 3d (FAT-76): company dividends are taxed as dividend income, stacked above non-savings and savings income, with no NI and not counted as earnings for State Pension qualifying years. A person's three kinds of income go through `stackedIncomeTax` together, which sets the personal allowance against them as ITA 2007 s25 requires; the projection keeps the split in `taxDetail.personalAllowanceSplit` and says so in the income tax line when the allowance isn't simply set against non-savings income first. Partnership profit shares stay non-savings income with Class 4 NI. A director's salary pays Class 1 like any other (there is no "own company, no NI" rule); `is_director` is stored but changes no figure. No new tables or columns.

**`rental_details`** (1:1 where type = rental, Phase 3e): `property_asset_id` (not null, FK → assets), `void_months numeric(4,2)`, `annual_expenses numeric(14,2)`, `use_property_allowance boolean`, `rent_a_room boolean`.

**As built (FAT-78,** migration `20261208000000_property_rental.sql`, tests `supabase/tests/property_rental.sql`**):** rental income linked to a property.
- `incomes`: a rental has no `person_id` (check `incomes_rental_no_person`); it is split between the property's owners by their shares. `escalation_type` gains `rental` (rental growth, `economic.rentalGrowth`), the default for rent. A rental can't be `one_off`. `incomes` gains `unique (id, case_id)` so details can check the case.
- `rental_details`: `income_id`, `owner_id`, `case_id`, `income_type` (= rental), `property_asset_id` and `property_category` (= property), `void_months numeric(4,2)` 0 to 12, **nullable** (null = the **rental void months** setting, `economic.rentalVoidMonths`, default 0; the plan called it `property.voidMonths`, but it is an economic assumption with its own unit, months), `annual_expenses numeric(14,2)` ≥ 0 (base-year money, rising with the rent). Foreign keys to `incomes (id, owner_id)`, `(id, income_type)` and `(id, case_id)` cascade; to `assets (id, case_id)` and `(id, category)` they don't, so a property with rent can't be deleted until the rent is (the app says so). `rent_a_room` came with FAT-79; `use_property_allowance` was never added (below).
- A deferred trigger (`check_rental_rules()`) requires a rental income to have its details. `save_income` saves them and removes them when the type changes; `clone_case` copies them, pointing at the copied income and property.
- The engine (`property/rental.ts`, `projection/project.ts`): each year rent − voids (rent × void months ÷ 12) − expenses = profit, split by the owners' shares. A person's rental profits make one property business (ITTOIA 2005 s264): profits and losses are added together and a loss is carried forward against later rental profit (ITA 2007 s118). The taxable profit is property income (FAT-79, below), with no NI, and not earnings for the State Pension. Gross income counts the profit, not a loss; the cash cost of a loss (expenses above the rent) comes with spending in Phase 4. A rental whose property isn't in the case is left out, with a warning.

**As built (FAT-79,** migration `20261208100000_rent_a_room.sql`, tests `supabase/tests/property_rental.sql`**):** the property allowance, rent-a-room relief and the 2027/28 property rates.
- `rental_details.rent_a_room boolean not null default false`: a furnished room let in the owners' own home (a lodger). The app offers it only for a main residence; the engine gives the relief only where the property is the main residence (otherwise a warning). `save_income` saves it and `clone_case` copies it. Existing rows default to false.
- No `use_property_allowance` column (decided at FAT-79): the engine always takes whichever of the allowance and the expenses gives less profit, which is what an adviser would elect.
- Reliefs (`property/reliefs.ts`, ITTOIA 2005): each person's rent falls in two parts. **Rent-a-room** receipts (s786): full relief up to the limit (`property.rentARoomLimit`, £7,500; s793), the alternative method above it (receipts − the limit, no expenses; s797), or receipts − expenses, whichever is least. The limit is halved when more than one living owner has the rent (ss789, 790). **Other rent** gets the property allowance (`property.propertyAllowance`, £1,000 each; Part 7A): full relief up to it (s783BF), partial relief above it (receipts − the allowance, no expenses; s783BH), or receipts − expenses, whichever is least. Rent-a-room receipts never count towards the allowance (s783BB(2)). The two parts together, less losses brought forward, are the taxable property income. Notes in the year's lines say which relief was used and how much it took off. Not modelled: rent from a connected company, employer or partnership, which can't use the property allowance (ss783AN-783AQ).
- Tax (`tax/property.ts`, `tax/stacked.ts`): property income is a part of income of its own, stacked after other non-savings income and before savings and dividends (ITA 2007 s16A). From 2027/28 it is charged at the property rates (`property.basicRate`/`higherRate`/`additionalRate`, 24/44/49%, s11CA) in the usual bands; in 2026/27 the settings carry the main rates, so the tax is as before. The personal allowance goes against other income first, then property, savings and dividends in whatever order gives the least tax (s25(3A)); before 2027/28 in whatever order gives the least tax (s25(2)). `taxDetail` gains `propertyTax` and `propertyTaxSettings`, and `personalAllowanceSplit.property`. The year's tax lines add "Income tax on property income".
- Scottish taxpayers: Scottish income tax isn't calculated yet (FAT-36), so their property income is taxed at the main rates, as their other income is (with the existing warning). Welsh taxpayers: the Welsh property rates (s11CB) are proposed at 10p each in the Welsh 2027-28 draft budget, which gives the same totals; not yet voted.
- Section 24 (finance costs) is FAT-80, below.

**As built (FAT-163,** migration `20261208110000_rental_yield.sql`, tests `supabase/tests/property_rental.sql`**):** rent as a gross yield on the property's value.
- `rental_details.gross_yield numeric(6,4)`, nullable, 0 < yield ≤ 1 (0.05 = 5%). Null = a £ rent (`incomes.amount`). `save_income` saves it and `clone_case` copies it.
- When set, each year's rent = the yield × the property's value at the start of the year (6 April; in the first year, the value entered for the property). It follows the property's growth (its own rate or the property growth setting), not rental growth: 5% of £1,000,000 = £50,000, then with 10% growth 5% of £1,100,000 = £55,000. Voids and expenses come off it as usual. The income's escalation applies to the expenses only. The app saves `amount` 0 and `frequency` annual for a yield rent; the engine doesn't use them. The start and end years still apply.
- The app asks for the yield to 2 decimal places of a percent at most, so the database never rounds it.

**As built (FAT-80,** migration `20261208120000_section24.sql`, tests `supabase/tests/property_rental.sql`**):** Section 24, finance costs on residential lets.
- ~~`property_details.annual_finance_costs`~~ (interim, FAT-80): **removed in FAT-102** (migration `20261225000000_drop_annual_finance_costs.sql`). The finance costs are now each year's interest on the mortgages secured on the property (`liabilities.secured_on_asset_id`, FAT-101), split by the owners' shares of the property. The migration kept any amount entered in the property's notes, with what to do (none on dev). `save_property` and `clone_case` no longer have it.
- `case_person_profiles.section24_finance_costs_bf numeric(14,2) not null default 0`, ≥ 0: finance costs not yet relieved before the case, carried forward from earlier returns. Set through `profiles.setSection24BroughtForward` (only that column is written); `clone_case` copies it.
- The engine (`property/section24.ts`, `projection/project.ts`), in years a property is let: on a dwelling (every use but commercial and land) the finance costs aren't deducted (ITTOIA 2005 s272A); each owner gets a tax reduction of the basic rate (the property basic rate, `property.basicRate`, from 2027/28: Finance Act 2026 Sch 1 para 40) × the lowest of the finance costs plus any brought forward, the property profits after losses brought forward, and adjusted total income (net income less savings and dividends, less the allowances deducted) (ss274A, 274AA). What isn't relieved is carried forward (s274AA(4)). The reduction is capped at the income tax due; any excess is lost. On commercial property and land the interest is an ordinary expense. A main residence's interest isn't counted (a lodger's room is rent-a-room). The year's property asset carries `property.mortgageInterest` and `property.financeCosts` (`section24`, `expense` or null) for the drill-down (FAT-102).
- The property allowance's relief brings in no expenses, finance costs included (s783BH(3)), so with finance costs each person's tax is worked out with the allowance and with receipts less expenses, and the one with less tax kept (a tie keeps expenses, so the costs aren't lost). Notes say which, and when finance costs went unrelieved.
- `taxDetail.section24` (the result and `applied`); a tax line "Finance cost relief (Section 24)" with a negative amount; notes per property for the finance costs. Tested against HMRC's worked examples (Examples 1, 2 and 4, with carry-forward).
- Not modelled: Scottish taxpayers' rate from 2027/28 (the main basic rate is used until Scottish tax, FAT-36); apportioning a mixed-use property's interest; finance costs of a property not let that year.


#### Spending: **Phase 4** (built in FAT-100, migration `20261223000000_spending.sql`)

FAT-100 diverged from the first sketch here: the board (AddSpending, FactSpending) asks for repeating purchases, starts and ends at an age, retirement or a death, step changes and what's kept after a death, so those are columns and a steps table. Rulings: `docs/superpowers/plans/2026-12-12-spending.md`.

**`outgoings`**
| Column | Type | Notes |
|---|---|---|
| case_id / client_id | uuid not null | unique (id, case_id) for the parts and the scenario events |
| kind | text check | regular, repeating, one_off, gift |
| description | text not null | |
| category | text check | living_costs, asset_purchases, gifts_support, professional_fees, housing, other (debt repayments, premiums and contributions come from their own tables) |
| is_essential | boolean not null default true | discretionary is cut first in a shortfall (Phase 6) |
| amount | numeric(14,2) > 0 | in the case's base-year money; each time for a repeating purchase |
| frequency | text check | monthly or annual (regular), annual (repeating), once (one-off), once or annual (gift) |
| every_years | smallint 2–50 | repeating only |
| start_kind / start_tax_year / start_age / start_age_person_id | | now, a tax year, an age (whose: the payer, else the given client) or retirement. A once item needs its tax year |
| end_kind / end_tax_year / end_age / end_age_person_id | | never, a tax year, an age (the last year paid is the one before), the first death (paid that year) or the second |
| escalation_type / escalation_rate | text check / numeric | cpi, rpi, cpi_plus (rate = the margin), fixed (rate), none |
| survivor_share | numeric 0–1 | after a client's death, from the next year, the share still spent; null: all |

**`outgoing_shares`**: `outgoing_id`, `person_id`, `share`. **No rows = joint: split equally between the living clients.** FAT-100 writes one row (share 1) for one person's item.

**`gift_details`** (1:1, kind = gift): `recipient_person_id` (a household member) or `recipient_name`, `treatment` check ('pet','normal_expenditure','annual_exemption'). The treatment is used from Phase 8 (FAT-126).

**`outgoing_steps`**: `from_kind` (tax_year, age, retirement), `from_tax_year` / `from_age`, `person_id` (whose age or retirement; null: the payer, or both for a joint item), `amount`, `sort_order`. Regular and repeating items only; the latest started applies.

**Scenario changes** are `scenario_events` of type `spending_change` with `outgoing_id` (cascade): params `{change: amount | later_start | earlier_stop | left_out, amount}`, the tax year in `trigger_value` (none for left out). An amount replaces the amount and the steps from its year.

Written through `save_outgoing(p_id, p_outgoing, p_person_id, p_gift, p_steps)`; copied by `clone_case` and `duplicate_scenario`. The engine: `spending/spending.ts` (`spendingSchedule`), in `project.ts` as `household.spending` and `spendingItems` (each with who paid it, `paidBy`, FAT-105), part of `outgoings`, paid from each payer's surplus and cash reserve, then the other client's reserve (a couple's cash is pooled, FAT-105). Contributions the clients choose are paid only from what's left after spending and tax, and cut back otherwise; net pay contributions never are (FAT-105, `household.chosenContributions`, `household.intoPlans`).

#### Contributions: **Phase 3f** (pension) and **Phase 4** (ISA and others)

**`contributions`** (built in FAT-82, migration `20261208130000_contributions.sql`; Gift Aid added in FAT-83, `20261208140000_gift_aid.sql`)
| Column | Type | Notes |
|---|---|---|
| case_id / client_id / person_id | uuid not null | the contributor; the pot must be theirs (trigger `contributions_pot_owner`) |
| asset_id | uuid | FK → `dc_pension_details(asset_id)`, cascade: a DC pension only (Phase 4 widens this for ISA, LISA, GIA and cash). Null for Gift Aid, required otherwise (`contributions_pension_pot`) |
| charity_name | text | Gift Aid only, required there (`contributions_gift_aid`) |
| employment_income_id | uuid | the employment it's paid through. With the constant `employment_type = 'employment'`, FK → `incomes(id, income_type)` **on delete restrict**: an employment with contributions can't be deleted until they're removed or relinked. Must be the same person's (trigger `contributions_employment_owner`). A linked contribution runs only in years the employment pays |
| method | text check | salary_sacrifice, net_pay, relief_at_source, employer_only, gift_aid (Phase 4 adds personal_no_relief) |
| employee_basis / employee_value | text check ('percent','amount') / numeric(14,4) | a percent is of the employment's basic salary, not the bonus; null for employer_only |
| employee_amount_is_net | boolean not null default false | relief at source £ amounts: entered net of basic rate tax; Gift Aid: always true (the amount paid) |
| employer_basis / employer_value | text check / numeric(14,4) | both or neither |
| frequency | text check | monthly, annual, one_off (one_off needs a single start year) |
| start_tax_year / end_tax_year | int | null = from the case start / no end |
| escalation_type / escalation_rate | text check / numeric | none, cpi, rpi, earnings, salary, fixed; a rate only for fixed |

Check constraints: workplace methods (salary_sacrifice, net_pay, employer_only) and any percent or employer part need `employment_income_id`; percents at most 100%; years in order. A Gift Aid donation is an amount paid (net), with a charity and no pot, employer part or employment. `clone_case` copies contributions, remapping the pot and the employment.

**`pension_input_history`** (Phase 4): `person_id`, `tax_year`, `pension_input_amount`, `was_scheme_member boolean`. These are the three earlier years used for carry-forward.

#### Assets: core and DC pensions in **Phase 3b**, remaining categories in **Phase 5**

**`assets`**
| Column | Type | Notes |
|---|---|---|
| case_id | uuid not null | |
| category | text check | property, cash, investment, pension, business, tangible, other |
| asset_type | text not null | FK → asset_types.code (category must match) |
| name / provider | text | |
| current_value | numeric(14,2) not null | as at the case valuation date |
| growth_rate | numeric(9,6) | null = use the assumption for `asset_types.default_growth_key` |
| is_system_reserve | boolean not null default false | Cash Reserve. **One per modelled person per case**: auto-created, 100% owned by that person, can't be deleted (uniqueness enforced by a trigger, since the owner is in `asset_ownership`) |
| notes | text | |

**`asset_ownership`**: `asset_id`, `person_id`, `share`, with `primary key (asset_id, person_id)`. Shares must total 1.0. Joint = two rows at 0.5. `joint_tenancy boolean` on `property_details` and `cash_details` decides survivorship vs a share passing under the will.

One-to-one detail tables (PK = FK = `asset_id`, plus `owner_id`):

| Table | Phase | Key columns |
|---|---|---|
| `property_details` | 5 (disposals 3h) | property_use check (main_residence, second_home, buy_to_let, holiday_let, commercial, land, overseas), purchase_price, purchase_date, purchase_costs, sale_costs_rate default 0.015, joint_tenancy boolean, prr_full boolean, prr_occupied_from/to (partial PRR) |
| `cash_details` | 3c/5 | account_type, interest_rate, is_cash_isa boolean, access check (instant, notice, fixed_term), is_emergency_fund, minimum_balance, joint_tenancy |
| `investment_details` | 3d/5 | wrapper check (isa, lisa, jisa, gia, onshore_bond, offshore_bond, vct, eis, seis, bpr_portfolio, aim_portfolio, other), platform, yield_rate, income_treatment check (reinvest, distribute), base_cost (GIA cost pool at valuation) |
| `dc_pension_details` | 3b | pension_type check (sipp, personal, workplace, gpp, ssas, other), uncrystallised_value, crystallised_value (`check (uncrystallised + crystallised = assets.current_value)` via trigger), tfc_rate default 0.25 (for protected TFC), protected_pension_age |
| `other_asset_details` | 5 (FAT-107) | project_value, base_cost, is_wasting, business_relief (replaces the planned `business_details` and `tangible_details`; see below) |

**As built (FAT-67,** migrations `20261207010000_assets.sql` and `20261207011000_check_asset_rules_branches.sql`, tests `supabase/tests/assets.sql`**):** the DC pension part only. (A first migration, `20261207000000_dc_pensions.sql`, made a separate `dc_pensions` table; the next one drops it, unused, in favour of this design.)
- `asset_types` is seeded with one row, `dc_pension` (category pension, growth from `economic.pensionReturn`; since FAT-171 no default key: a pension grows at its risk level's rate). Signed-in users can read it; changes ship as migrations.
- `assets` as above, plus `client_id`, `value_as_at date not null` (the date of the value; the engine takes it as the value on 6 April of the first tax year) and `annual_charge numeric(9,6)` (0 to 10%, a share of the value after growth; null = none). `growth_rate` is limited to −20% to 20%. `name` is the provider or scheme. There is **no `is_system_reserve` yet**: it comes with the cash reserve (Phase 3c).
- `asset_ownership` also carries `case_id` and `client_id` (for the clone guard and RLS checks); `share numeric(7,6)` in (0, 1]. Deleting a person who owns an asset is refused.
- `dc_pension_details`: `pension_type` (default personal), `crystallised_value` (≤ the fund value), `tfc_rate` **nullable** (null = the standard rate; a protected rate in (0, 1], used from FAT-69), `protected_pension_age` 40 to 60. There is no `uncrystallised_value` column: it is the fund value less the crystallised value.
- Deferred constraint triggers (`check_asset_rules()`) check at commit that shares total 1, a pension has exactly one owner, a pension has its details row, and the crystallised value isn't more than the fund value.
- `save_dc_pension(p_id, p_asset, p_person_id, p_details)` saves all three rows in one transaction; the app always uses it. Deleting the asset deletes its ownership and details.
- `clone_case` copies assets, their ownership and details (step 9).

**As built (FAT-73,** migration `20261207060000_cash_accounts.sql`, tests `supabase/tests/cash_accounts.sql`**):** cash accounts, so savings interest can be taxed (Phase 3c). Interest comes from the account's balance and rate; savings interest isn't entered as an income record.
- `asset_types` gains `cash_account` (category cash, interest from `economic.cashReturn`).
- `cash_details`: `account_type` check (current, easy_access, notice, fixed_term; default easy_access), `interest_rate numeric(9,6)` 0 to 20%, nullable (null = the cash interest setting), `is_cash_isa boolean` default false. The interest rate lives here, not in `assets.growth_rate`: for cash, `assets.growth_rate` and `annual_charge` must be null. Not built yet: the access, emergency fund, minimum balance and `joint_tenancy` columns (Phase 5); on death a share passes to the other living owners in proportion to their shares, else to the surviving client.
- `check_asset_rules()` gains a cash branch: the details row is required, the growth and charge columns are null, and a cash ISA has exactly one owner. A joint account has two or more owners whose shares total 1.
- `save_cash_account(p_id, p_asset, p_owners, p_details)` saves the asset, its owners (`[{person_id, share}]`, replacing the old ones) and its details in one transaction.
- `clone_case` copies `cash_details` too (step 9).
- The engine (`cash/accounts.ts`, `projection/project.ts`): each year's interest is the balance on 6 April × the rate. It stays in the account and each owner's share is their savings income (FAT-72), or tax-free in a cash ISA. A share owned by someone who isn't a client is added to the account but not taxed (with a warning). The cash reserve (`is_system_reserve`) is still the engine's own, not stored. It earns interest too (FAT-109): the cash interest setting on its balance on 6 April, kept in the reserve (the asset year's `growth`) and taxed as its owner's savings income (audit line `<year>:income:savings-interest:cash-reserve:<personId>`, label *Savings interest: cash reserve*). It isn't paid straight into a plan, so it isn't in `household.intoPlans`.

**As built (FAT-78,** migration `20261208000000_property_rental.sql`, tests `supabase/tests/property_rental.sql`**):** property, so rental income can be linked to it (Phase 3e).
- `asset_types` gains `property` (category property, growth from `economic.propertyGrowth`).
- `property_details`: `property_use` as above (default buy_to_let), `purchase_price`, `purchase_date`, `purchase_costs` (all nullable, ≥ 0; kept for capital gains tax in 3h, unused until then), `joint_tenancy boolean` default false. The purchase date can't be after `assets.value_as_at` (a future purchase is a scenario event, Phase 7). Not built yet: `sale_costs_rate` and the PRR columns (3h). Growth uses `assets.growth_rate` (−20% to 20%, null = the setting); `annual_charge` must be null.
- `check_asset_rules()` gains a property branch: the details row is required, no charge, the purchase date rule, and joint tenants are two or more owners with equal shares.
- `save_property(p_id, p_asset, p_owners, p_details)` saves the asset, its owners and its details in one transaction. `clone_case` copies `property_details`.
- The engine: the value on 6 April of the first tax year is the entered value (a warning if the valuation date is outside that year); it grows each year at its rate. Property isn't liquid: it can't fund a shortfall. On death a share passes like a cash account's, to the other living owners, else the surviving client; tenants in common passing under a will comes with Phase 8.

**As built (FAT-89,** migration `20261209000000_gia.sql`, tests `supabase/tests/gia.sql`**):** general investment accounts (GIAs) and their sales, so capital gains can be worked out (Phase 3h).
- `asset_types` gains `gia` (category investment, growth from `economic.investmentReturn`).
- `investment_details`: `wrapper` check (only `gia` for now; ISAs, bonds and the rest come in Phase 5), `base_cost numeric(14,2)` ≥ 0 (the section 104 pool's cost on the valuation date), `yield_rate numeric(9,6)` 0 to 20% (part of the growth, a total return), `income_treatment` check (reinvest, distribute; default reinvest). Growth uses `assets.growth_rate` (−20% to 20%, null = the setting) and `assets.annual_charge` (0 to 10%, null = none). Owners as for cash accounts (one, or joint shares totalling 1).
- `check_asset_rules()` gains an investment branch: the details row is required.
- `save_investment(p_id, p_asset, p_owners, p_details)` saves the asset, its owners and its details in one transaction; the details are updated in place, so saving doesn't delete the sales. `clone_case` copies `investment_details` and remaps the sales.
- `scenario_events` gains `investment_id` (→ `investment_details`, on delete cascade) and the type `investment_sale`: `trigger_kind` `tax_year`, `trigger_value` the first tax year (2000 to 2100), params `{ sell: amount | all, amount, endTaxYear, increase: none | cpi | fixed, increaseRate }`. An amount with no last year is sold once; selling everything is once, with no increase.
- The engine (`investments/gia.ts`, `projection/project.ts`): sales come off at the start of the year in order, each capped at what's left and taking cost × sold ÷ value before it (TCGA 1992 s42); the proceeds go to the owners' cash reserves by share; each owner's share of the gain is on `PersonYear.capitalGains` (taxed from FAT-91). Then the yield on what's left is each owner's dividend income; reinvested, it stays in and adds to the pool (HMRC CG57707). Growth is on what's left, then charges on the value after growth. On death a share passes like a cash account's and is rebased to its value then (s62).

**As built (FAT-90,** migrations `20261210000000_property_sales.sql` and `20261210000100_property_residence_periods_grants.sql`, tests `supabase/tests/property_sales.sql`**):** property sales, with private residence relief. Sale costs are a setting (`economic.propertySaleCosts`, 2%) or the sale's own rate, so there is no `sale_costs_rate` column; the PRR columns planned above became a periods table.
- `property_details.capital_improvements numeric(14,2)` ≥ 0, nullable: part of the base cost. `property_details` gets `unique (asset_id, case_id)` so other tables can point at it with the case.
- `property_residence_periods`: `asset_id`, `case_id`, `from_date`, `to_date` (null = to the sale), `to_date >= from_date`; owner-only RLS, no access signed out; cascades with the asset and its details. The app checks the rest: periods need a purchase date, start on or after it, are in date order without overlapping, and only the last can be open. A main residence with no periods is taken as the main home throughout.
- `save_property(p_id, p_asset, p_owners, p_details, p_periods jsonb default '[]')` (the 4-argument version is dropped): the details are updated in place, not deleted and re-added, so saving keeps the sales; the periods are replaced. `duplicate_scenario` and `clone_case` copy `property_id`, the periods and the improvements.
- `scenario_events` gains `property_id` (→ `property_details (asset_id, case_id)`, on delete cascade) and the type `property_sale`: `trigger_kind` `tax_year`, `trigger_value` 2000 to 2100, no other asset named, one per property per scenario (`scenario_events_one_property_sale`). Params `{ price, saleCostsRate }`, both nullable: blank sells at the projected value with the setting's costs; a price is in that year's money; costs 0 to 20%.
- The engine (`property/sale.ts`, `projection/project.ts`): the whole property is sold on 6 April of the sale year. The asset row's growth takes it to the price, the costs are charges, and the net proceeds move to the owners' cash reserves by share; rent stops. Base cost = purchase price + purchase costs + improvements (rebased to the value at an owner's death, s62). Gain = net proceeds − base cost. PRR (TCGA ss222–223): a fraction of the gain, (days lived in ∪ the final period) ÷ days owned, the final period being `cgt.prrFinalPeriodMonths` (9) before the sale; a main residence with no periods gets it all; the fraction restricts a loss too. Each owner's share of the gain after relief, with the relief, is on `PersonYear.capitalGains` (taxed from FAT-91); the 60-day reporting note is added for UK residential property. Warnings: no purchase price (no gain worked out), a non-client owner, a sale outside the projection, two sales of one property, two main residences.

**As built (FAT-91,** migration `20261211000000_capital_losses_bf.sql`, tests `supabase/tests/property_sales.sql`**):** capital gains tax.
- `case_person_profiles.capital_losses_bf numeric(14,2) not null default 0`, ≥ 0: allowable losses not yet used before the case. Set with `profiles.setCapitalLossesBroughtForward` (only that column is written); `clone_case` copies it.
- The engine (`tax/cgt.ts`, `projection/project.ts`): per person per year, on their share of each sale's gain or loss (`PersonYear.capitalGains`). This year's losses come off in full; losses brought forward only down to the annual exempt amount (TCGA 1992 s2(2), s3(5)); then the annual exempt amount (`cgt.annualExemptAmount`). The taxable gain is at `cgt.basicRate` within the basic rate band left after taxable income (all income after the personal allowance, savings and dividends included; the band as extended for relief at source contributions and Gift Aid) and `cgt.higherRate` above (s1H, s4); the personal allowance is never set against gains. Unused losses are carried forward and die with the person. The result is on `PersonYear.capitalGainsTax` and `taxDetail.capitalGainsTax` (with each disposal's share of the losses, exempt amount and tax, by gain), and `household.capitalGainsTax`.
- It's kept apart from `PersonYear.tax`, so net income and the tax rate on income aren't distorted: it's paid from the person's cash reserve in the sale year (the 60-day payment for UK residential property is noted). The invariants count it as a use of money. The Gift Aid tax charge compares the charities' claim with income tax plus CGT (ITA 2007 s424). Where a rental's property allowance choice changes taxable income, the choice with the least tax including CGT is kept.
- Not modelled: Business Asset Disposal Relief, investors' and founders' relief (no business assets until Phase 5); carrying back losses in the year of death (s62(2)). Scottish taxpayers use the UK bands for CGT, as they should.

**As built (FAT-93,** migrations `20261212000000_investment_bonds.sql` and `20261212000100_save_investment_not_bonds.sql`, tests `supabase/tests/investment_bonds.sql`**):** investment bonds, their premiums and segments, withdrawals and the 5% allowance. Bonds have their own `bond_details` table rather than rows in `investment_details`, as they share none of its columns (no base cost, yield or income).
- `asset_types` gains `onshore_bond` and `offshore_bond` (category investment, growth from `economic.investmentReturn`).
- `bond_details`: `asset_id`, `case_id`, `wrapper` (onshore_bond, offshore_bond; must match the asset type), and the history before the valuation date from the provider's statement: `withdrawals_to_date` and `gains_taxed` (≥ 0, default 0), `allowance_available` (≥ 0, null = worked out from the premiums less the withdrawals, assuming no excess so far). `unique (asset_id, case_id)`; owner-only RLS, no access signed out.
- `bond_premiums`: `asset_id`, `case_id`, `premium_date`, `amount` > 0, `segments` 1 to 10,000 (→ `bond_details`, on delete cascade). The first premium starts the bond; later ones are top-ups. At least one is required, none after the valuation date (`check_asset_rules`).
- `save_bond(p_id, p_asset, p_owners, p_details, p_premiums)` saves it all in one transaction; the details are updated in place, so the withdrawals are kept, and the premiums are replaced. `save_investment` no longer touches bonds. `duplicate_scenario` and `clone_case` copy the details, premiums and withdrawals.
- `scenario_events` gains `bond_id` (→ `bond_details (asset_id, case_id)`, on delete cascade) and the type `bond_withdrawal`: `trigger_kind` `tax_year`, `trigger_value` the first tax year, params `{ basis: amount | premiums, amount, rate (of the premiums paid, 0 to 100%), endTaxYear, increase: none | cpi | fixed, increaseRate }` (an increase only for an amount).
- The engine (`investments/bonds.ts`, `projection/project.ts`): withdrawals are taken on 6 April, evenly across the segments, capped at the value, and paid to the owners' cash reserves by share (`PersonYear.bondWithdrawals`); they aren't income. Policy years run from the first premium's date (29 February → 28 February). Each premium adds `bonds.allowanceRate` (5%) of itself at the start of each policy year from the one it was paid in, for `bonds.allowanceYears` (20) (ITTOIA 2005 s507); what isn't used carries forward. Withdrawals over the allowance in a policy year are the excess, a chargeable event gain at the end of the policy year (worked out in FAT-94, taxed in FAT-95), and the allowance carried forward is then nil. Then growth (its own rate or the setting), then charges. The owners are the lives assured: on a death a share passes to the other living owners; on the last owner's death the bond ends and its value goes to the surviving client's cash reserve at the end of that year, the same year as the gain and as the other assets pass (changed 10 Dec 2026; it was the next 6 April). Warnings: a non-client owner, a valuation outside the first year, a withdrawal before the case.

**As built (FAT-94,** no migration: plan params are checked by Zod**):** chargeable events and their gains.
- `bond_withdrawal` params gain `basis: all` (surrender everything, once: no amount, rate, last year or increase) and `method: across | segments` (plans saved before have none: across). Segments are equal shares of the bond (agreed 10 Dec 2026): cashing in k of n takes k/n of its value, premiums, withdrawals to date, gains to date and allowance; exact for one premium, an approximation with top-ups.
- The engine (`investments/bonds.ts`): on 6 April, whole segments are cashed in first (enough to cover the amount, rounded up; the extra goes to cash too), then withdrawals across the segments left (set against the allowance), then a surrender of everything. A surrender's gain (ITTOIA 2005 s491) = proceeds + earlier withdrawals − premiums − earlier gains, of the share surrendered; a loss gives no gain, and up to the earlier gains is a deficiency (relief in FAT-95). An excess (s507) is a gain at the end of the policy year, except in a year the bond is surrendered (s498: the final gain takes the year's withdrawals in). The last life assured's death (s484) gives a gain on the value at the end of the tax year (deaths are taken as then), the deceased's; the payout to the survivor's cash reserve is in the same year, a transfer with no second gain.
- Results: `AssetYear.bond.events` (`BondChargeableEvent`: kind, date, segments, the working, gain, deficiency, and the start and last excess dates for top-slicing), `segmentsBought`, `surrendered`, `allowance.surrendered`; `PersonYear.bondGains` (`BondGainShare`), each owner's share (s469). Gains aren't taxed yet (FAT-95).

**As built (FAT-95,** no migration**):** income tax on bond gains, with top-slicing relief.
- `tax/bonds.ts`: the gains are savings income and the highest part of income, above dividends (ITTOIA 2005 s465A, ITA 2007 s1012), counted in adjusted net income in full (so they can taper the personal allowance and set the savings allowance tier). The allowance other income left, then what's left of the starting rate band, then the savings allowance the interest didn't use, then the savings rates from where other taxable income ends (`gainsSliceTax`).
- Top-slicing relief (ss535-537, FA 2020 rules; `topSlicingRelief`): TL = tax on the gains − the savings basic rate × the gains; the annual equivalent = Σ each gain ÷ its N; RL = (tax on the annual equivalent as the top slice, with the allowance, starting rate and savings allowance worked out again on it − the savings basic rate × it) × gains ÷ annual equivalent; relief = TL − RL if more than nil, never more than the tax on the gains less the tax treated as paid on them. Gift Aid is ignored in both (s535(7)); the basic rate comes off both, offshore too (IPTM3830). Reproduces HMRC's three IPTM3850 examples to the penny. **Agreed with the adviser (10 Dec 2026):** the relief never takes away tax on other income. Where the slice falls in nil bands RL can be below nil and TL − RL more than the tax on the gains, so it's capped (`limit`). The cap is used rather than flooring TL and RL at nil, which would stop an offshore gain's relief where only the notional basic rate makes TL negative, and the personal allowance restored on the slice. The onshore tax treated as paid can still reduce tax on other income, down to nil.
- N (`topSlicingYears` in `investments/bonds.ts`, s536): complete years from the start for a surrender, segments or death; for an excess, whole policy years from the start or the last excess in the projection (an excess before the case isn't known, so it counts from the start); at least 1. Stored on `BondGainShare.years`.
- Deficiency relief (s539; `deficiencyRelief`): a surrender's deficiency takes that much income out of the higher rates down to the lower rate beside each, the biggest saving first.
- Onshore bonds: tax at the savings basic rate (the setting: 20% in 2026/27, 24% from 2027/28 in the tables) is treated as paid (s530), after the reliefs; it can take the year's income tax to nil, not below. Offshore: none.

**As built (FAT-167,** migration `20261213000000_stocks_and_shares_isa.sql`, tests `supabase/tests/stocks_and_shares_isa.sql`**):** stocks and shares ISAs, built in Phase 3j ahead of the LISA (FAT-97) rather than in Phase 5.
- An ISA is an investment with `investment_details.wrapper = 'isa'` and `asset_type = 'isa'` (a new `asset_types` row, growth key `economic.investmentReturn`). The wrapper check is now `wrapper in ('gia','isa')`, and `check_asset_rules` adds `investment_details_wrapper` (the wrapper must match the asset type) and `asset_ownership_isa_one_owner` (an ISA has exactly one owner). `save_investment` and `clone_case` needed no change: the wrapper is in the details payload, and the type follows it on insert. The wrapper can't be changed once saved (the form disables it).
- Base cost: not asked for; saved as 0 (`InvestmentSaveSchema` makes it optional and sets 0 for an ISA, required for a GIA).
- In the projection (`project.ts`, `isTaxFreeWrapper`): growth, charges and yield are worked out as for a GIA. The yield is tax-free income (`SavingsIncome.isaIncome`, kept apart from `taxFree`, which is cash ISA interest that stays in the account), not dividends. A sale makes no gain and goes nowhere near the CGT computation: the proceeds go to the owner's cash reserve and are recorded on `PersonYear.isaSales`; the investment's year record shows each sale with cost and gain 0, and the cost pool stays at 0. On the owner's death it passes on as a GIA does, in the year of death (the ISA additional permitted subscription isn't modelled).
- Golden case `projection-075` (awaiting adviser sign-off with FAT-99): the same sale as `projection-067` from an ISA, with a 2% yield paid out.

**As built (FAT-97,** migration `20261214000000_lifetime_isa.sql`, tests `supabase/tests/lifetime_isa.sql`, `tests/cashflowLisa.test.ts`, `tests/cashflowLisaUi.test.tsx`**):** Lifetime ISAs.
- A LISA is an investment with `wrapper = 'lisa'` and `asset_type = 'lisa'` (sort order 420). The wrapper check is `in ('gia','isa','lisa')`; a LISA has one owner and no base cost, as an ISA. In code, `isTaxFreeWrapper` covers `isa` and `lisa` and `isOneOwnerWrapper` the one-owner rule.
- Payments in are contributions with the new method `personal_no_relief` ("Personal (no tax relief)"), and `contributions.asset_id` may now name a LISA: the foreign key to pension pots was dropped and `contributions_check()` checks the asset's kind (`contributions_asset_kind`: a pension pot for the pension methods, a LISA for `personal_no_relief`). Constraint `contributions_personal_no_relief`: an amount (not a percentage), no employer part, no employment (`contributions_needs_employment` widened to allow that). Pension code ignores the method.
- Settings (Tax tables, per-year overrides): `isa.lifetimeLimit` (existing), `isa.lifetimeBonusRate`, `isa.lifetimeWithdrawalCharge` (existing), and new `isa.lifetimeMinContributionAge` 18, `isa.lifetimeMaxContributionAge` 50 (payments only while under it), `isa.lifetimeChargeFreeAge` 60. Ages are taken on 6 April of the tax year.
- Engine (`contributions/lisa.ts`): `lisaContributionsYear` pays each payment, uprated as other contributions, while the owner is within the ages and up to the year's limit (shared across the owner's LISAs, in the order they're listed); anything over the limit or outside the ages isn't paid in and gives one warning per person. The bonus is the bonus rate on what's paid. `lisaWithdrawalCharge` is the charge rate on the amount withdrawn, nil from the charge-free age, for a reason other than `other` (first home, terminal illness), or in the year the owner dies.
- In the projection: payments come out of the owner's take-home pay (net surplus) and go in, with the bonus, at the end of the year (`InvestmentAssetDetail.paidIn` and `bonus`; `PersonYear.lisaPayments`). A sale (`params.reason`, default `other`) is tax-free, as an ISA sale, less any charge: `IsaSaleShare.charge`, `PersonYear.lisaWithdrawalCharge`, `HouseholdYear.lisaWithdrawalCharge`. The charge counts in total tax and charges (and the invariants), never in income tax. A LISA that has passed on a death is charged nothing on withdrawal (the first-home conditions — the £450,000 price, the 12 months since opening — and opening before 40 aren’t checked). The bonus counts as an external contribution to the household's wealth.
- Golden cases (awaiting adviser sign-off with FAT-99): `projection-076` (payments and bonus, closing £27,338.75 in 2028) and `projection-077` (Ann's withdrawal charged £2,500; Bob's first-home withdrawal not charged).
- In the projection (`personYear`): `taxDetail.bondGains` (`BondGainsTaxResult`); its `tax` (what the gains add, after the reliefs and the tax treated as paid, below nil where they reach the tax on other income) is in `PersonYear.tax` and the Gift Aid charge check. The gains add to taxable income for the CGT basic rate band. An audit line `tax:<person>:bond-gains-tax` gives the working. Settings: every `savings.*` key is also used by `bondGainsTax` (a sensitivity probe).
- Simplifications: the allowance goes against gains last (no s25(2) least-tax choice between dividends and gains); the s530(3)-(5) reductions and non-resident periods (time-apportionment) aren't modelled; deficiency relief is given against the year's income in a simple order; a death gain falls in the deceased's last tax year.

**`bond_premiums`** (Phase 3i): `asset_id`, `premium_date`, `amount`, `segments smallint`, `withdrawals_to_date numeric`, `previous_gains numeric`. There is one row per premium (top-up), because the 5% allowance and the years for top-slicing run per premium. *Built in FAT-93 (above), with the withdrawals to date and gains taxed moved to `bond_details`, as they're for the whole bond.*

**`subscription_lots`** (Phase 3j). *Built in FAT-98 (below): the scheme is the holding's wrapper, not a column on the lot, and carry-back is the claim year itself.*

**As built (FAT-98,** migration `20261215000000_venture_capital.sql`, tests `supabase/tests/venture_capital.sql`, `tests/cashflowVentureCapital.test.ts`, `tests/cashflowVentureCapitalUi.test.tsx`**):** VCT, EIS and SEIS. Design: `docs/superpowers/specs/2026-12-10-venture-capital-design.md`.
- A holding is an investment with `wrapper` and `asset_type` `vct`, `eis` or `seis` (sort orders 430, 440, 450), one owner (`asset_ownership_venture_one_owner`) and no base cost (its lots carry it). In code: `isVentureWrapper`, `isOneOwnerWrapper`, `hasNoBaseCost`.
- **`subscription_lots`**: `id`, `owner_id`, `case_id`, `asset_id` (foreign key to `investment_details(asset_id, case_id)`, cascading), `subscription_date`, `amount > 0`, `relief_rate` 0..1 (null: no relief, e.g. bought second-hand), `relief_amount` (null: rate × amount; never more), `claim_tax_year` (required with a rate). `check_asset_rules` adds `subscription_lots_date` (on or before the holding's `value_as_at`) and `subscription_lots_asset_kind` (a VCT, EIS or SEIS holding), through the constraint trigger `subscription_lots_rules`. RLS as the other case tables; `clone_case` copies the lots. One lot per subscription: each has its own holding clock, and the dates are kept for business relief (FAT-125) and the reliefs in FAT-170.
- New subscriptions are scenario events `investment_subscription` (`investment_id`, first tax year, `params` `{amount, endTaxYear, increase, increaseRate, carryBack}`; check `scenario_events_investment_subscription`). Each year's subscription is its own lot (`<event id>:<year>`), dated 6 April.
- Settings (Tax tables, per-year overrides): `ventureCapital.vctRate`, `vctLimit`, `eisRate`, `eisLimit`, `eisLimitKnowledgeIntensive` (kept, not yet used: FAT-170), `seisRate`, `seisLimit`, and new `vctHoldingYears` 5, `eisHoldingYears` 3, `seisHoldingYears` 3.
- Engine (`investments/ventureCapital.ts`): `newSubscriptionLots`; `reliefForYear` (existing lots claimed in the year use up the scheme's limit first, new lots are relieved up to it in date order, then the reduction is given VCT, EIS, SEIS, oldest first, up to the tax due); `sellFromLots` (the value spread over the lots by cost held, oldest sold first; inside the holding period the relief withdrawn is the lesser of the relief on the part sold and the rate × its proceeds; an EIS or SEIS gain is exempt only after the period with relief kept, a loss is allowable on the cost less relief kept; a VCT's gains and losses are never chargeable); `rebaseLotsOnDeath`.
- In the projection: sales come first on 6 April, then the year's new subscriptions go in (from the owner's take-home pay: `PersonYear.ventureSubscriptions`, `HouseholdYear.ventureSubscriptions`, `InvestmentAssetDetail.subscribed`), then growth. Relief is a tax reduction after bond top-slicing and deficiency relief and before the tax treated as paid on onshore bond gains (`BondGainsTaxInput.otherReductions`, `afterBondReliefs`); it can't make income tax less than nil and what's left is lost. EIS and SEIS carried back are claimed in the year before, when it's projected (a warning otherwise). Relief withdrawn is income tax in the year of the sale (`PersonYear.ventureReliefWithdrawn`). `taxDetail.ventureCapital` has what's due and given on each lot, `applied` and `withdrawn`; audit lines `tax:<person>:venture-relief` and `venture-relief-withdrawn`. VCT dividends are tax-free; EIS and SEIS dividends are taxed. A holding with a value and no lots gets a warning and is treated as one lot of unknown cost, so a sale has no cost and no relief to withdraw. On a death nothing is withdrawn: the holding passes on rebased to its value, with no relief or clock, and its new subscriptions stop.
- Golden cases (awaiting adviser sign-off with FAT-99): `projection-078` (a £20,000 VCT subscription, relief capped at the £3,486 of tax) and `projection-079` (EIS carried back into 2026/27, and an earlier holding sold inside its 3 years).
- Not modelled (FAT-170): EIS and SEIS loss relief against income, EIS deferral relief, SEIS reinvestment relief, the knowledge-intensive limit, and other ways relief is withdrawn (e.g. value received, the company ceasing to qualify). Business relief for inheritance tax is FAT-125.

**As built (FAT-172,** migration `20261217000000_scenario_plans.sql`, tests `supabase/tests/scenario_plans.sql`, `tests/cashflowScenarioPlans.test.ts`, `tests/cashflowScenarioPlansUi.test.tsx`**):** plans a scenario creates, the first part of transfers and consolidation (FAT-168). Design: `docs/superpowers/specs/2026-12-10-transfers-design.md`.
- **`assets.scenario_id`** (nullable; foreign key `(scenario_id, case_id)` to `scenarios(id, case_id)`, cascading on delete; indexed). Null: one of the case's facts, seen by every scenario. Set: a new plan that only that scenario sees, whose money comes from transfers (FAT-173 onwards).
- Rules: a scenario plan starts at nil (`assets_scenario_plan_nil`: `current_value = 0`; in `check_asset_rules`, no crystallised value, base cost or premiums); only a DC pension, cash account, investment (not VCT, EIS or SEIS: their shares can't be transferred) or bond (`assets_scenario_plan_kind`); a bond in a scenario is exempt from `bond_premiums_required`. `scenario_id` can't change once set (trigger `assets_scenario_fixed`). The save functions (`save_dc_pension`, `save_cash_account`, `save_investment`, `save_bond`) take it in `p_asset`.
- `duplicate_scenario` copies the scenario's plans (ownership, details, the contributions into them) and points the copy's events at the copies. `clone_case` moves each plan to the cloned scenario, and leaves out plans of scenarios it doesn't copy (archived ones), with their contributions.
- In code: `scenarioId` on the four record and save schemas (`scenarioPlanId`, default null; a nil refinement with `SCENARIO_PLAN_NIL`). `scenarioFacts(facts, scenarioId)` keeps the case's plans and the scenario's own, and drops the contributions and subscription lots of any other; the workspace and `scenarioProjection` both use it. A bond with no premiums isn't projected until a transfer pays into it (FAT-175).

**As built (FAT-107,** migration `20261228000000_other_assets.sql`, tests `supabase/tests/other_assets.sql`, `tests/cashflowOtherAssets.test.ts`, `tests/cashflowOtherAssetsUi.test.tsx`**):** businesses, cars, art and collectables, and other assets; and Premium Bonds. One details table, `other_asset_details`, replaces the planned `business_details` and `tangible_details`. Rulings, 13 December 2026.
- `asset_types` gains `business` (category business, growth from `economic.businessGrowth`), `car` and `art` (category tangible) and `other_asset` (category other); the last three have no growth setting (`default_growth_key` is now nullable).
- `other_asset_details` (1:1, also `case_id` and `category`): `project_value boolean` (off: held at today's value), `base_cost numeric(14,2)` ≥ 0, nullable (for capital gains tax; blank = the gain isn't worked out, with a warning), `is_wasting boolean` (art and other assets only: a life of 50 years or less, exempt under TCGA 1992 s45), `business_relief boolean` (a business only; for inheritance tax, Phase 8).
- `check_asset_rules()` gains a branch for the three categories: the details row is required, no annual charge, a projected asset that isn't a business has a `growth_rate` (a business with none uses the business growth setting), the wasting and business relief switches only where they apply.
- `save_other_asset(p_id, p_asset, p_owners, p_details)` saves the asset (its `asset_type` sets the category), its owners and its details in one transaction. `clone_case` copies the details and each asset's sales.
- `cash_details.is_premium_bonds boolean` default false: one owner, not also a cash ISA (`cash_details_one_tax_kind`). The prize rate is the interest rate; the prizes stay in the account and are tax-free (ITTOIA 2005 s693), audit line `<year>:income:premium-bonds-prizes:<id>:<personId>`.
- A sale is a scenario event, `asset_sale` (`asset_id`, `trigger_kind` tax_year; params `price` (null = its value then) and `saleCostsRate` 0 to 20% (null = none)); at most one per asset per scenario (`scenario_events_one_asset_sale`), and only of an asset with `other_asset_details` (`check_asset_sale_rules`).
- The engine (`other/assets.ts`, `projection/project.ts`): the asset grows only when projected, at its own rate or (a business) the setting; it's never drawn on in a shortfall. A sale is on 6 April: all of it, the price less sale costs to the owners' cash by their shares. Capital gains tax: a car is exempt (s263), as is a wasting asset; art has the chattels exemption (s262, `cgt.chattelsExemption`, £6,000): a gain at or below it is exempt, above it the gain is at most 5/3 of the excess, and a loss is worked out as if sold for the exemption. A business is taxed on its gain (no business asset disposal relief yet). On a death, the share passes as property does.

**`asset_iht_details`** (Phase 8, 1:1): `relief_type` check (none, bpr, apr), `relief_rate`, `qualifying_from_date`, `aim_listed boolean`, `in_trust boolean`, `excluded_property boolean`. Pensions need no flag: the engine applies the in-estate rules by date (from April 2027).

#### Guaranteed pensions: **Phase 3a** (separate tables, not assets; see decision D2)

**`state_pensions`** (FAT-63, built): one per person per case (`unique (case_id, person_id)`), copied by `clone_case`.

| Column | Type | Notes |
|---|---|---|
| forecast_weekly | numeric(8,2) | New State Pension: the DWP forecast or the amount being paid, £ a week. Takes priority over qualifying years |
| basic_weekly / additional_weekly | numeric(8,2) | Reached State Pension age before 6 April 2016: the basic and additional (SERPS/S2P) State Pension being paid, £ a week |
| weekly_as_at | date | When the weekly amounts applied. Required with any amount, null without |
| qualifying_years | smallint 0–60 | NI qualifying years, used when there's no forecast |
| qualifying_years_as_at | date | The date they're counted to. Required with the years |
| continue_accruing | boolean | Gets NI credits or pays voluntary contributions: a year every year until State Pension age |
| deferral_years | smallint 0–20 | The default choice; a scenario will be able to change it (FAT-159) |

Checks: a forecast and pre-2016 amounts are never both set, and there is always a weekly amount or qualifying years. Which scheme applies comes from date of birth and sex (men born from 6 April 1951, women from 6 April 1953, get the new State Pension), not from a column. The income is worked out by the engine (`statePension/income.ts`) and never stored.

**`db_pensions`** (FAT-64, built): any number per person per case, copied by `clone_case`.

| Column | Type | Notes |
|---|---|---|
| scheme_name | text 1–200 | |
| annual_pension | numeric(14,2) | Deferred: the pension a year at normal retirement age, before any tax-free cash. Being paid: the amount being paid |
| pension_as_at | date | When that amount applied: revaluation (or increases) run from its tax year |
| in_payment | boolean | Already being paid: only the increases apply; no start age and no tax-free cash |
| normal_retirement_age | smallint 50–75 | |
| start_age_years / start_age_months | smallint 50–80 / 0–11 | When it's taken; null years means the normal retirement age. The default choice; a scenario will be able to change it (FAT-159) |
| revaluation_type / _rate / _cap | text (cpi, rpi, fixed, none) / numeric(7,6) / numeric(7,6) | While deferred. A rate only with fixed; a cap only with CPI or RPI. CPI and RPI never go below 0 |
| increase_type / _rate / _cap | as revaluation | Once paid, each April after it starts |
| early_retirement_factor / late_retirement_factor | numeric(7,6) | % a year, simple, pro rata by month |
| commutation_factor | numeric(6,2) > 0 | £ of cash per £1 a year of pension given up. Needed for tax-free cash |
| tax_free_cash | text (none, maximum, amount) + `tax_free_cash_amount` | Maximum is the HMRC limit, 25% of (20 × the pension left + the cash). Every choice is capped at what's left of the person's Lump Sum Allowance when it starts (FAT-69), with a warning, so less pension is given up |
| survivor_rate | numeric 0–1 | Used from Phase 8 |
| cetv / cetv_as_at | numeric(14,2) / date | Both or neither. Shown on the balance sheet only |

The income is worked out by the engine (`dbPension/income.ts`) and never stored: revalued from the amount's tax year to the start year, adjusted for early or late retirement, less the pension given up for cash, then increased each year. The first year pays the whole months to 6 April. A start before the normal minimum pension age is projected with a warning; a scheme not marked as being paid whose start has passed is left out with a warning. The pension is taxed as non-savings income with no NI; the tax-free cash is tax-free.

**`annuities`** (FAT-65, built): annuities *already being paid*, any number per person per case, copied by `clone_case`. Buying one in future is a scenario event (`buy_annuity`, FAT-119), which will use the same yearly income calculation.

| Column | Type | Notes |
|---|---|---|
| provider | text 1–200 | |
| annual_amount | numeric(14,2) | The amount being paid a year at `amount_as_at`, before tax |
| amount_as_at | date | Increases run once each tax year after this date's |
| increase_type / _rate / _cap | text (cpi, rpi, fixed, none) / numeric(7,6) / numeric(7,6) | As DB pensions: a rate only with fixed; a cap only with CPI or RPI; CPI and RPI never go below 0. `none` = level |
| end_date | date | Fixed-term annuity: the last payment date, after `amount_as_at`. null = for life |
| guarantee_years | smallint 0–30 | Used from Phase 8 |
| joint_life_person_id / joint_life_rate | uuid / numeric (0, 1] | Both or neither; someone else in the household. Used from Phase 8. The person can't be deleted while named here (no cascade) |

The income is worked out by the engine (`annuity/income.ts`) and never stored. The last year of a fixed-term annuity pays the whole months from 6 April to the day after the end date; one that ended before the projection is left out with a warning. Taxed in full as non-savings income with no NI; it doesn't trigger the MPAA. Purchased life annuities (bought with non-pension money, with a tax-free capital element) aren't covered.

#### Liabilities: **Phase 4** (student loans in **3g**)

**`liabilities`** (FAT-101, built; migrations `20261224000000_liabilities.sql`, `…000100_liability_change_check.sql`, `…000200_liability_change_paid_from.sql`; design and rulings `docs/superpowers/plans/2026-12-12-liabilities.md`)
| Column | Type | Notes |
|---|---|---|
| case_id / client_id | uuid not null | |
| category | text check | mortgage, personal_loan, car_finance, credit_card, other |
| name | text 1–200 | the lender or name |
| balance / balance_as_at | numeric(14,2) ≥ 0 / date | taken as the balance on 6 April of the first year (a warning if the date is in another year) |
| interest_rate | numeric(7,5) 0–1 | the rate now |
| secured_on_asset_id | uuid | FK (secured_on_asset_id, case_id) → assets, on delete set null; mortgages only (required on save) |
| repayment_type | text check (repayment, interest_only, part_and_part) | mortgages only, required |
| interest_only_part | numeric(14,2) > 0 | part and part only |
| term_end | date | a mortgage's term end (required); a loan's optional end, when what's left is paid in one sum (car finance, PCP) |
| fixed_until / reversion | date / text check (base, set) | after the fixed period: the base rate setting (`economic.baseRate`) plus `reversion_margin`, or `reversion_rate` |
| reversion_margin / reversion_rate | numeric(7,5) | one with its reversion only |
| monthly_payment | numeric(14,2) > 0 | a mortgage's is optional (blank: worked out from the rate and term); a loan's is required unless a card is cleared monthly |
| overpay_yearly / erc_rate / offset_asset_id | numeric(14,2) / numeric(7,5) 0–0.2 / uuid | mortgages only; the offset is a cash account (FK, on delete set null) |
| cleared_monthly | boolean | credit cards only: not projected |

A single table with category-specific nullable columns and check constraints per category (`liabilities_mortgage`, `liabilities_part_and_part`, `liabilities_reversion`, `liabilities_cleared`, `liabilities_loan_payment`), as decision D5.

**`liability_ownership`** (FAT-101): `liability_id`, `person_id`, `owner_id`, `case_id`, `client_id`, `share` (0, 1], `created_at`; the borrowers, as `asset_ownership`. Joint is two rows of 0.5.

**`scenario_events.liability_id`** with event type `liability_change` (FAT-101): params `{change, amount, paidFrom, rate}`; change pay_off, overpay (amount), remortgage (rate) or move_with_home, from a tax year (`scenario_events_liability_change`). Written with `save_liability(p_id, p_liability, p_owners)`; `clone_case` (section 14) and `duplicate_scenario` copy them. The schedule is worked out by the engine (`liabilities/schedule.ts`), monthly and summed per tax year, and never stored.

**Payments into accounts and bond top-ups** (FAT-103; migrations `20261226000000_contribution_allowances.sql`, `20261226000100_payment_target.sql`): `scenario_events` rows with event type `account_payment` or `bond_top_up`, `target_asset_id` the account or bond (asset_id null), `person_id` the payer (null for a joint account, paid by the owners' shares), `trigger_kind` tax_year and `trigger_value` the first tax year. `account_payment` params `{amount, frequency (annual, monthly, one_off), endTaxYear, increase (none, cpi, earnings, fixed), increaseRate, paidFrom (cash, surplus)}`; `bond_top_up` params `{premium, segments, frequency (one_off, annual), endTaxYear}`. Check `scenario_events_payment` (columns, trigger, a one-off has no last year, the params), and the deferrable constraint trigger `scenario_events_payment_rules` (`check_payment_rules()`): an account payment's target is an ISA or general investment account or a cash account, a top-up's a bond; the payer owns the plan (or it's joint when person_id is null); a plan made in a scenario is only paid into in that scenario. Saved once for each scenario ticked, like a subscription (`subscriptionCopies.ts`). `clone_case` (step 11b) copies them onto the copied plans.

**`case_person_profiles.unused_aa1`, `unused_aa2`, `unused_aa3`** (FAT-103): numeric(14,2) ≥ 0, nullable; unused pension annual allowance for the 1st, 2nd and 3rd tax year before the case, for carry forward. Null means not a member that year. Written with `profiles.setUnusedAnnualAllowance` (an upsert); `clone_case` copies them.

**`student_loans`** (FAT-86, built; migration `20261208150000_student_loans.sql`): `id`, `owner_id`, `case_id`, `client_id`, `person_id`, `plan` check (plan_1, plan_2, plan_4, plan_5, postgraduate), `balance numeric(14,2)` ≥ 0, `balance_as_at date`, `first_repayment_tax_year smallint` (2000–2100), `first_loan_before_cutoff boolean` default false, timestamps. Constraints: `student_loans_one_per_plan` unique (case_id, person_id, plan); `student_loans_first_year` (plan_2 from 2016, postgraduate from 2019, plan_5 from 2026, else 2000); `student_loans_cutoff_plan` (only plan_1 and plan_4 can be before the cut-off: 1 Sep 2006 and 1 Aug 2007, written off at 65). Case facts, copied by `clone_case`. Thresholds, rates and write-off terms come from config. Balance tracking, interest and write-off are FAT-87. This is separate from `liabilities` because the repayment rules are completely different.

#### Protection: **Phase 4, built (FAT-104)** (payouts used in Phase 8)

Migration `20261227000000_protection.sql`; rulings in `docs/superpowers/plans/2026-12-13-protection.md`.

**`protection_policies`**: one row per policy, case facts. `policy_type` check (life, family_income_benefit, critical_illness, income_protection); `life_kind` (level_term, decreasing_term, whole_of_life; life only); `basis` (single, joint_first, joint_second: joint is the first two clients, premiums half each); `cover_amount` or `salary_multiple` (life through a job, with `employment_income_id`); `cover_falls_with` (mortgage, rate) with `falls_with_liability_id` or `cover_fall_rate` (decreasing life); `cover_shape` (critical illness: level, decreasing); `start_date` (life), `end_date` (term life, critical illness; family income benefit's *Paid until*), `end_age` (income protection); `benefit_amount` (family income benefit a year, income protection a month), `benefit_increase` (level, rpi, rate) + `benefit_increase_rate`; `waiting_weeks` (4, 8, 13, 26, 52), `benefit_period` (to_age, one_year, two_years), `own_occupation`, `children_cover`; `premium_amount`, `premium_frequency` (monthly, annual), `premium_basis` (guaranteed, reviewable, indexed); `in_trust`, `payout_to` (clear_mortgage, survivor_cash, outside_household); `employment_income_id` ("Through a job": premiums only in years the job pays). The checks `protection_policies_life`, `_falls`, `_fib`, `_ci`, `_ip`, `_benefit`, `_multiple` and `_dates` give each type exactly its own fields. Deleting the mortgage or the job clears the link (on delete set null), except a salary multiple's job, which `protection_policies_multiple` keeps.

**`policy_lives`**: `policy_id`, `person_id` (primary key both): one life, or two for a joint policy. Written with the policy by `save_protection_policy(p_id, p_policy, p_lives)` (security invoker), which raises `policy_lives_count` when the count doesn't fit the basis. The app carries them as `ProtectionPolicy.lives`.

**Changes in each scenario** (life cover): `scenario_events` type `protection_change` with `policy_id` (cascade), trigger `tax_year`, params `{change: stop_paying | take_out}`, from 6 April of that year (check `scenario_events_protection_change`). `clone_case` copies policies, lives and changes; `duplicate_scenario` copies the changes.

**The engine** (`packages/core/src/cashflow/protection/premiums.ts`, used by `project()`): a premium is due on the 6th of each month the policy is in force (an annual premium counts a twelfth each month); indexed premiums rise with `economic.rpi` from the year after the case starts. Paid from the payers' cash reserves as outgoings: `household.protectionPremiums`, `ProjectionYear.protection` (each policy's months and premium) and an audit line `{year}:outgoing:protection:{policyId}`. Premiums stop after a death year (a joint second-death policy passes to the survivor).

#### Estate and IHT: **Phase 8**

**`beneficiary_nominations`**: who receives a specific asset or policy on a death.
| Column | Notes |
|---|---|
| asset_id / policy_id | exactly one set (check constraint) |
| on_death_of_person_id | null = on the owner's death |
| beneficiary_kind | check (person, charity, trust, estate, other) |
| beneficiary_person_id / beneficiary_name | person if kind = person |
| share | shares for one asset and death scenario must total 1.0 |
| is_binding | binding nomination vs expression of wish (pensions) |

**`estate_distributions`**: the residuary estate under the will, per deceased person: `deceased_person_id`, `beneficiary_kind`, `beneficiary_person_id` / `beneficiary_name`, `share`, `passes_to_direct_descendant` (calculated from relationships, overridable). **No rows = default: everything to the surviving spouse or civil partner, otherwise equally to children.**

**`lifetime_gifts`**: gifts *already made* before the valuation date (future gifts come from `outgoings` and scenario events): `donor_person_id`, `gift_date`, `amount`, `gift_type` (pet, clt, exempt types), `recipient_person_id` / `recipient_name`.

**As built (FAT-171,** migrations `20261229000000_risk_levels.sql`, `20261229000100_save_dc_pension_gar.sql` and `20261229000200_risk_level_default.sql`, tests `supabase/tests/risk_levels.sql`**):** risk levels and attitude to risk.
- `assets.risk_level smallint` (1 to 7): set on every investment account (GIA, ISA, Lifetime ISA, VCT, EIS, SEIS) and every DC pension, and null on everything else (`assets_risk_level_where`). Plans saved before FAT-171 were set to 4, Balanced. A row inserted without a level gets 4 (trigger `assets_default_risk_level`), so direct inserts keep working; `save_investment` and `save_dc_pension` take `riskLevel` in `p_asset` (missing: 4). Investment bonds have no level: they still grow at `economic.investmentReturn`, now labelled "Investment bond return".
- Growth: a plan with no rate of its own grows at its level's setting, `economic.riskReturn1` to `economic.riskReturn7` (defaults 2% to 8%, one point a level), with the usual per-year, case and scenario overrides. `economic.pensionReturn` is retired (its overrides deleted); `asset_types.default_growth_key` is null for the types that now take their level's rate.
- `case_person_profiles.attitude_to_risk smallint` (1 to 7, nullable: not recorded). Set with `profiles.setAttitudeToRisk` (only that column is written). A plan is flagged when its level is above its owner's attitude; a joint plan is checked against the more cautious owner.
- `duplicate_scenario` copies a scenario plan's level; `clone_case` copies the levels and the attitudes.

### 4.5 Scenario decisions: **Phases 6 to 8**

**`funding_strategies`** (Phase 6, 1:1 with scenario): `strategy` check (tax_efficient, isa_first, pension_first, preserve_pension, natural_yield, equalised, custom), `auto_fund_shortfalls boolean default true`, `auto_save_surplus boolean default true`, `surplus_destination` check (own_cash_reserve) default `own_cash_reserve`. More destinations (e.g. ISA first) are a future backlog item, and the check list is simply extended.

**`funding_priority_overrides`** (Phase 6): `scenario_id`, `asset_id`, `priority smallint`, `minimum_balance`, `excluded boolean`. Used for the custom order and per-asset floors.

### 4.6 Scenario events (pension choices built in FAT-159, DC withdrawal plans in FAT-68; the rest in Phase 7; `death` in Phase 8)

**As built (FAT-159,** migrations `20261206040000_scenario_events.sql` and `20261206041000_clone_case_scheme_variable.sql`, tests `supabase/tests/scenario_events.sql`**):** brought forward from Phase 7 for the pension choices only. A pension record holds the facts and a default choice; a scenario other than the base can make a different one.

| event_type | Record (real FK, cascade) | params (camelCase JSON, strict Zod in `schemas/scenarioEvents.ts`) |
|---|---|---|
| `defer_state_pension` | `state_pension_id` | `deferralYears` 0–20 |
| `take_db_pension` | `db_pension_id` | `startAgeYears` (50–80, null = normal retirement age), `startAgeMonths`, `taxFreeCash` (none, maximum, amount), `taxFreeCashAmount` |

- Columns as planned below, plus `case_id`, `state_pension_id` and `db_pension_id`. Composite FKs `(scenario_id, case_id)`, `(state_pension_id, case_id)`, `(db_pension_id, case_id)` keep the scenario and pension in the event's case; deleting either deletes the choice. `trigger_kind` / `trigger_value` are both null for a pension choice (for Phase 7's timed events). One choice per pension per scenario (unique).
- Copied by `duplicate_scenario` (same pensions) and `clone_case` (pointed at the copied scenarios and pensions; archived scenarios aren't copied, so neither are their choices).
- **The base scenario always uses the records' defaults.** The engine ignores a scenario's choices while it is the base (it can become the base later), with a warning. A choice whose params don't fit, for a DB scheme already being paid, or for tax-free cash with no commutation factor, is not used, with a warning.
- The engine swaps the chosen values into the pension facts before planning (`projection/choices.ts`), so the State Pension and DB calculations are unchanged, and adds a "Scenario choice" note in the first year.

**As built (FAT-68,** migrations `20261207020000_dc_withdrawal_plans.sql` and `20261207021000_dc_withdrawal_check_nulls.sql`, tests `supabase/tests/dc_withdrawal_plans.sql`**):** DC pension withdrawal plans, also brought forward from Phase 7. A pot's record holds facts only; how money is taken from it is a scenario decision, and **the base scenario has plans too** (a pot has no default plan).

| event_type | Record (real FK, cascade) | params |
|---|---|---|
| `dc_drawdown` | `dc_pension_id` | `crystallise` (all, amount, none), `crystalliseAmount`, `annualIncome` (gross, the first year's), `endAge` (null: for life), `increase` (none, cpi, fixed), `increaseRate` |
| `dc_ufpls` | `dc_pension_id` | `annualAmount` (gross, the first year's), `endAge`, `increase`, `increaseRate` |
| `dc_tfc_only` | `dc_pension_id` | `crystallise` (all, amount), `crystalliseAmount` |
| `dc_small_pot` | `dc_pension_id` | none (FAT-160): the whole pot as one lump sum at the age; at most one per pot per scenario (`scenario_events_one_small_pot`) |

- `dc_pension_id` (rather than the planned general `asset_id`) has the foreign key `(dc_pension_id, case_id)` → `dc_pension_details (asset_id, case_id)`, so a plan can only name a DC pension in its own case; deleting the pension deletes its plans.
- A plan starts at an age: `trigger_kind = 'age'`, `trigger_value` 40 to 100 (the end age is in params). Any number of plans per pot per scenario.
- Copied by `duplicate_scenario` and `clone_case` (step 9, with each pot).
- The engine (`dcPension/withdrawals.ts`): ages are on 6 April; withdrawals come off at the start of the year, before growth; crystallisations, then UFPLS, then drawdown income, then a small pot; each capped at what's in its part of the pot.
- **Small pots (FAT-160,** migration `20261207050000_small_pots.sql`, tests `supabase/tests/small_pots.sql`; HMRC PTM063700**):** paid in the first tax year the member is the age on 6 April, if the pot is then no more than `pensions.smallPotLimit` (£10,000) and they can draw on it; never moved later. A quarter of the uncrystallised part is tax-free, the rest and all the crystallised part is pension income; it uses none of the Lump Sum Allowance and doesn't trigger the MPAA. Personal pots (SIPP, personal, GPP, other) count towards 3 in a lifetime, starting from `case_person_profiles.small_pots_taken`; workplace and SSAS pots are occupational and not counted. A plan that can't be paid is skipped with a warning (never paid another way).

**As built (FAT-173,** migration `20261218000000_pension_transfers.sql`, tests `supabase/tests/pension_transfers.sql`**):** transfers between DC pensions, brought forward from Phase 7. A transfer goes into **any** of the holder's pensions: an existing one (consolidating two pots the client has now) or a plan the scenario creates (FAT-172).

| event_type | Records (real FKs, cascade) | params |
|---|---|---|
| `transfer` | `asset_id` (from), `target_asset_id` (to) | `amount` (`'all'` or £ > 0), `exitCharge` and `adviserFee` (`{basis: rate\|amount, value}` or null; a rate 0–1), `feeFrom` (transfer, cash), `monthsOutOfMarket` (0–12), `redirectContributions` (default true), `blockTransfer` (default false; needs `'all'`) |

- `asset_id` and `target_asset_id` have FKs `(…, case_id)` → `assets (id, case_id)`, on delete cascade: deleting either pot deletes the transfer. `scenario_events_asset_only` keeps them null on every other event type; `scenario_events_transfer` needs both, different, the other record ids null, `trigger_kind = 'tax_year'` with `trigger_value` 2000–2100, and an amount of `'all'` or a number above nil.
- A deferred constraint trigger, `scenario_events_transfer_rules` (`check_transfer_rules`), refuses: either side not a DC pension (`scenario_events_transfer_kind`); pots of different people (`…_pot_holder`); a plan another scenario created (`…_scenario`: each pot's `scenario_id` is null or the event's); a block transfer into a pot the scenario didn't create (`…_block`).
- `dc_pension_details.has_guaranteed_annuity_rate boolean not null default false`, saved by `save_dc_pension`.
- Copied by `duplicate_scenario` (same pots) and `clone_case` (step 11b, only when both pots were copied).
- **The engine** (`transfers/pensionTransfers.ts`, in `project.ts`): transfers run at the start of the tax year, before withdrawals and growth. Sources first, then receivers: what leaves a pot is worked out from its opening value less earlier departures that year, and arrivals land afterwards, so the order of transfers into a pot doesn't matter. The money moved keeps its split between crystallised and uncrystallised. The exit charge, then an adviser fee taken from the transfer, come off what arrives; a fee from cash is an outgoing of the holder's cash reserve (`household.adviserFeesFromCash`, in `outgoings`). Money out of the market earns no growth for the months set. If less is left than the amount, what's left is moved, with a warning.
- **What a transfer stops and loses**: after a transfer of everything, the pot's withdrawal plans stop (a "Withdrawals stop" note) and, with `redirectContributions`, its contributions go into the receiving pot from that year (following a chain of such transfers). Protected tax-free cash above the standard 25% (`DC_PCLS_FRACTION`), a protected pension age and a guaranteed annuity rate are lost on the money moved, each with a warning, unless it's a **block transfer**: everything, into a plan the scenario created, with no other money transferred into it; that plan then takes the source's protected tax-free cash and pension age. A block transfer that doesn't qualify is treated as ordinary, with a warning. Money into a pot with its own protection gets that protection in the projection, with a warning that it may overstate it. A transfer to or from a pot that's been inherited isn't used, with a warning (FAT-176 may extend this).
- Golden cases `projection-082` (consolidation) and `projection-083` (lost tax-free cash).

**As built (FAT-174,** migration `20261219000000_investment_transfers.sql`, tests `supabase/tests/investment_transfers.sql`**):** transfers between investments and cash ISAs, on the same `transfer` event. `params` gains `method` (`in_specie`, `cash` or null; check constraint `scenario_events_transfer_method`).

- **The kinds** `check_transfer_rules` allows, from `investment_details.wrapper` or `cash_details.is_cash_isa`: ISA or cash ISA to ISA or cash ISA (`isa_to_isa`); Lifetime ISA to Lifetime ISA (`lisa_to_lisa`) or to an ISA or cash ISA (`lisa_to_isa`); GIA to GIA (`gia_to_gia`, in specie unless `method` is `cash`); GIA to ISA or cash ISA (`bed_and_isa`). Anything else, VCT, EIS, SEIS and ordinary cash included, raises `scenario_events_transfer_kind`; the DC pension rules are unchanged.
- **Owners** (`scenario_events_transfer_owners`): an ISA or Lifetime ISA moves only between plans of the same one holder; a GIA to a GIA needs the same owners and shares; Bed and ISA needs the ISA's holder to own the GIA, alone or jointly.
- **The engine** (`transfers/investmentTransfers.ts`, in `project.ts`), before the year's loops, sources first and then receivers as for pensions:
  - **In specie** (ISA to ISA, Lifetime ISA to Lifetime ISA, GIA to GIA in specie): the base cost moves with the value, pro rata (s42 pooling); there's no disposal. The exit charge and an adviser fee from the transfer reduce the value that arrives, not the cost.
  - **A GIA in cash, and Bed and ISA**: a sale, with the gain (value moved less its share of the base cost, less the exit charge as a cost of sale; the adviser fee isn't one) in the owner's capital gains for the year. What arrives in a GIA starts its base cost at what arrives.
  - **Bed and ISA**: the amount is **what goes into the ISA** (`'all'`: what's left of the ISA allowance, `isa.annualLimit` less Lifetime ISA payments that year; an amount over that is cut to it, with a warning). Enough of the GIA is sold on 6 April to pay for it and the charges taken from it (worked back from `transferCosts`); from a joint GIA, only the ISA holder's share, and if that's too little, what there is is sold and subscribed, with a warning. Once the holder's tax for the year is known, the GIA **pays the capital gains tax the Bed and ISA causes**: at the end of the year it sells enough more (the tax with the Bed and ISA gains less the tax without them, after the annual exempt amount, losses and the rate band), that sale's own gain included, repeated until it settles; the proceeds go to the cash reserve, from which all CGT is paid (`soldForTax` on the transfer; audit line `…:bed-and-isa-tax:{event}`). What the GIA can't cover is paid from the cash reserve, with a warning. A note on the year says how the allowance was used. An ISA to ISA transfer doesn't use the allowance.
  - **A Lifetime ISA to an ISA** pays the withdrawal charge on the money moved (before the holder is 60), with a warning; it's in `household.transferCharges`.
  - Money out of the market earns no growth or interest for the months set. A plan held by someone who isn't a living client that year isn't moved, with a warning; after a death, inherited plans transfer as any other (an inherited Lifetime ISA as an ISA).
  - Each plan's `transfers` lists its moves; `PersonYear.isaSubscriptions` holds the Bed and ISA subscriptions.
- Golden case `projection-084` (Bed and ISA).

**As built (FAT-175,** migration `20261220000000_cash_and_bond_transfers.sql`, tests `supabase/tests/cash_and_bond_transfers.sql`**):** transfers out of ordinary cash accounts and between bonds, on the same `transfer` event. `method` gains `surrender` and `assign_to_spouse`; `params.segments` (1 to `BOND_SEGMENTS_MAX`, or null; check constraint `scenario_events_transfer_segments`) is the segments a surrender's new premium buys, null for as many as the surrendered bond held.

- **Cash.** An ordinary (non-ISA) account to another ordinary account with the same owners and shares (`cash_to_cash`), or to an ISA or cash ISA (`cash_to_isa`). A cash ISA to an ordinary account is refused (`scenario_events_transfer_kind`). Paying into an ISA is a subscription, like Bed and ISA with no sale or capital gains tax: the amount is what goes into the ISA (`'all'`: the rest of the allowance), the charges taken from the transfer come out of the account as well, and from a joint account only the ISA holder's share can go. The year's allowance note counts it ("£C paid in from cash").
- **Bonds.** Always the whole bond (`amount` must be `'all'`: `scenario_events_transfer_bond_all`), and the method says which:
  - **`surrender`**: into a bond with the same owners and shares (`scenario_events_transfer_owners`), existing or new in the scenario. On 6 April the bond is fully surrendered, a chargeable event, with the exit charge taken off the surrender value (so it reduces the gain; the adviser fee doesn't). Its withdrawals that year aren't taken, with a warning. What arrives is a new premium in the receiving bond on 6 April, with its own 5% allowance and `segments` (`addPremium` in `investments/bonds.ts`); months out of the market earn no growth on it. A premium-less bond new in the scenario is dormant until a premium arrives.
  - **`assign_to_spouse`**: from one client's sole bond to the other client's bond new in the scenario with no premiums (`scenario_events_transfer_assign`). Everything moves with it (premiums, segments, the allowance and withdrawals to date, gains taxed) and there's no chargeable event, exit charge or time out of the market; an adviser fee is paid from cash, as taking it from the bond would be a withdrawal (with a warning if *the transfer* was chosen). The spouse is treated as the life assured from then on, with a warning.
  - A bond can make one move a year; a later one that year isn't used, with a warning. A bond held by someone who isn't a living client that year isn't moved, with a warning.
- **The engine**: `transfers/bondTransfers.ts` (`bondTransfersForYear`) works out the year's moves from the values on 6 April; `project.ts` runs the bonds that leave first. Each bond's `transfers` lists its moves (`BondTransferYear`); the source of an assignment is `assigned`. Cash transfers use `transfers/investmentTransfers.ts`.
- Golden case `projection-085` (a bond surrender), FAT-176.

**As built (FAT-177,** migration `20261221000000_bed_and_sipp.sql`, tests `supabase/tests/bed_and_sipp.sql`**):** Bed and SIPP, a `transfer` event from a GIA to a DC pension (kind `bed_and_sipp`). `check_transfer_rules` allows a GIA into a DC pension whose holder owns the GIA, alone or jointly (`scenario_events_transfer_owners`); a method, segments, contributions following or a block transfer raise `scenario_events_transfer_kind`. Nothing else goes into a pension but another pension (FAT-173).

- **The amount is the net contribution.** `'all'` is the most that still gets basic rate relief: the relief limit (the higher of relevant UK earnings and `pensions.reliefBasicAmount`, FA 2004 s190) less the person's other net pay and relief at source contributions that year, net of `incomeTax.basicRate`. An amount over that still goes in, and the usual relief limit warning says the excess gets no top-up. It isn't capped at the annual allowance: those checks come in Phase 4, for every contribution.
- **The sale** (`transfers/investmentTransfers.ts`, as Bed and ISA): on 6 April enough of the holder's share of the GIA is sold to pay the net amount and the charges taken from the transfer, with the gain in their capital gains. If there's too little, what there is is sold and contributed, with a warning. The proceeds go to the cash reserve. At the end of the year the GIA sells more to pay the CGT the sale causes, in the same tax sale as Bed and ISA (`soldForTax`; what it can't cover is paid from the cash reserve, with a warning).
- **The contribution** (`project.ts`): each Bed and SIPP is a one-off relief at source contribution (`bed-and-sipp:{event}`, net, that year only) added to the person's contributions for the year, so `pensionContributionsYear` gives the provider's top-up, the relief limit, the band extension (which lowers the CGT rate on the sale's own gain too) and the pot's contribution at the end of the year; the client pays the net amount from the cash reserve. A note line `…:bed-and-sipp:{event}` says what was sold and paid in. Only a living client's own (not inherited) pots take one.
- Golden case `projection-086` (FAT-176). Employer contributions, carry-forward and the age-75 limit on relief are out of scope.

**Signed off with FAT-176:** `docs/cashflow/transfer-checklist.md` lists every kind of transfer, its treatment and its tests. The golden cases are `projection-082` (three pots consolidated; with `compareBase`, the golden runner also reports the base run as `base.<key>`), `083`, `084`, `085` (a bond surrender with an exit charge and a fee from cash) and `086` (Bed and SIPP).

Phase 7's planned design:

**`scenario_events`**
| Column | Type | Notes |
|---|---|---|
| scenario_id | uuid not null | |
| event_type | text check | retire, crystallise_take_max_tfc, regular_drawdown, ufpls_regular, buy_annuity, sell_property, downsize_property, one_off_outgoing, one_off_gift, change_spending, end_income, death |
| person_id | uuid | the person it applies to |
| asset_id / income_id / outgoing_id | uuid | the record it acts on, where relevant (FKs with cascade) |
| trigger_kind | text check (age, tax_year) | |
| trigger_value | smallint not null | age or tax year |
| params | jsonb not null default '{}' | type-specific parameters (amounts, rates, escalation, joint-life %, new property value…) |
| sort_order | smallint | order of events in the same year |

**Why JSONB here (the one exception to option (a)):** there will be a dozen-plus event types, each with 2–6 different parameters, and more arriving in Part 2 when the AI creates scenarios. One-to-one detail tables per event type would mean 12+ tiny tables and a migration for every new event. Instead, each `event_type` has a **strict Zod schema in `packages/core`** that is checked on save and when the engine reads it. Anything another table needs to join to (person, asset, income, outgoing, trigger) is a real column with a real foreign key. Only the parameters are JSONB. If you'd prefer typed tables, see decision D3.

---

## 5. Case cloning

`clone_case(source_case_id, new_name)` is a `security invoker` SQL function (so RLS still applies) that runs in one transaction. It:
1. inserts the new case;
2. copies each case-scoped table, building an **old-id → new-id map** in a temporary table so foreign keys *between* case rows (e.g. `contributions.asset_id`, `rental_details.property_asset_id`, `scenario_events.asset_id`) point to the new copies;
3. copies the scenarios and their decisions and overrides.

**Guard test:** a test reads the database catalogue for every table with a `case_id` (or that hangs off a case-scoped table) and fails if `clone_case` doesn't copy it. Adding a table in a later phase without updating cloning breaks the build.

**As built (FAT-46,** migration `20261204222817_clone_case_function.sql`, tests `supabase/tests/clone_case.sql`**):**
- Signature `clone_case(p_source_case_id, p_name, p_valuation_date, p_start_tax_year)`; the repository's `cases.clone()` defaults the tax year from the valuation date.
- The copy is always a **draft**, keeps the notes and records `cloned_from_case_id`.
- Scenarios copied: every current (not archived) scenario, plus the base scenario even if archived, so the copy has exactly one base. Each records `cloned_from_scenario_id`, which is also the old-to-new id map for scenario-scoped rows.
- A missing case, or another user's (invisible under RLS), raises `no_data_found`, shown as "Record not found."
- The guard checks every table with a `case_id` or `scenario_id` column has an `insert into public.<table>` in the function. **Convention: every case-scoped table carries `case_id`** (or `scenario_id`), even if it also hangs off another case row, so the guard sees it.
- Case status: the form offers Draft and Active only; archiving uses `archived_at`.

## 6. Which phase creates which table

| Phase | Ticket | Tables |
|---|---|---|
| 0 | FAT-40 | clients, people, relationships, cases, scenarios + shared triggers (updated_at, owner checks) |
| 1 | FAT-18 | case_person_profiles (age_at_death), clone_case() |
| 1b | FAT-19 | assumption_overrides |
| 2b | FAT-152 | client_opens, mark_client_opened() |
| 2 | FAT-20 | incomes, employment_details, self_employment_details, save_income() |
| 3a | FAT-21 | state_pensions (FAT-63, built), db_pensions (FAT-64, built), annuities (FAT-65, built) |
| 3b | FAT-22 | asset_types (seed), assets, asset_ownership, dc_pension_details, save_dc_pension() (FAT-67, built); profile columns (LSA, protection: FAT-69, built; MPAA trigger: FAT-70, built) |
| 3c | FAT-23 | asset_types `cash_account`, cash_details, save_cash_account() (FAT-73, built) |
| 3d | FAT-24 | investment_details (built early for GIAs by FAT-89 and stocks and shares ISAs by FAT-167; the other wrappers in Phase 5) |
| 3e | FAT-25 | asset_types `property`, property_details, save_property(), rental_details (FAT-78, built); rental_details.rent_a_room (FAT-79, built); rental_details.gross_yield (FAT-163, built); property_details.annual_finance_costs (FAT-80, interim; removed in FAT-102 for the mortgage interest) and case_person_profiles.section24_finance_costs_bf (FAT-80, built); profile column (Section 24 b/f) |
| 3f | FAT-26 | contributions |
| 3g | FAT-27 | student_loans (FAT-86, built) |
| 3h | FAT-28 | property_details.capital_improvements, property_residence_periods, scenario_events property_sale (FAT-90, built); case_person_profiles.capital_losses_bf (FAT-91, built) |
| 3i | FAT-29 | asset_types `onshore_bond`/`offshore_bond`, bond_details, bond_premiums, save_bond(), scenario_events bond_withdrawal (FAT-93, built) |
| 3j | FAT-30 | subscription_lots |
| 4 | FAT-31 | outgoings, outgoing_shares, gift_details, liabilities, liability_ownership, protection_policies, policy_lives, pension_input_history |
| 5 | FAT-32 | business_details, tangible_details; Cash Reserve per person |
| 6 | FAT-33 | funding_strategies, funding_priority_overrides |
| 7 | FAT-34 | scenario_events (pension choices brought forward in FAT-159 and DC withdrawal plans in FAT-68, built); the other event types |
| 8 | FAT-35 | asset_iht_details, beneficiary_nominations, estate_distributions, lifetime_gifts; profile columns (late spouse NRB/RNRB) |
| 10 | FAT-37 | assumption_presets, assumption_preset_values |

## 7. Mapping from the Excel schema

| Excel table | Outcome |
|---|---|
| Persons | → `people` (identity) + `case_person_profiles` (facts that change). Linked by `person_id` |
| PersonRelationships | → `relationships` (symmetric types stored once) |
| ClientUnit | → `clients`. Base year, risk profile and target income move to `cases` and scenarios / assumptions |
| ClientUnitMembers | Dropped: `people.client_id` |
| Scenarios | → `cases` (facts) **and** `scenarios` (decisions). This is the Case level the Excel was missing |
| Inflows | → `incomes` + detail tables. Engine and pension-generated rows are no longer stored. `tc` codes become engine logic, not stored data |
| InflowCategories / OutflowCategories | → check constraints and code lookups |
| Outflows | → `outgoings` + `outgoing_shares` + `gift_details`. Debt, premium and contribution rows are generated, not stored |
| Assets (+ Property/Cash/Investment extras) | → `assets` + one-to-one detail tables + `asset_ownership` |
| SubscriptionLots | → `subscription_lots` |
| Liabilities | → `liabilities` + `liability_ownership`; student loans → `student_loans` |
| PensionAssets | Split: DC → `assets` + `dc_pension_details`; DB → `db_pensions`; State → `state_pensions`; annuity in payment → `annuities`; drawdown plans → scenario events |
| DBPensionSurvivorBenefits | → `db_pensions.spouse_pension_rate` (+ the survivor from relationships) |
| ProtectionPolicies | → `protection_policies` + `policy_lives`; beneficiaries → `beneficiary_nominations` |
| AssetIHTDetails | → `asset_iht_details` (pension and spouse flags now come from rules and relationships) |
| AssetBeneficiaries | → `beneficiary_nominations` |
| IHTAssumptions / TaxConfig / TaxBandOverrides / EconomicAssumptions | → shipped tax tables in code + `assumption_overrides` |
| AssetFundingRules | → `asset_types` defaults + `funding_priority_overrides` |
| RetirementStrategies | → strategy definitions in code (`funding_strategies.strategy`) |
| FundingConfig | → `funding_strategies` (per scenario) |
| GeneratedFundingTransactions / GeneratedSavingTransactions | **Dropped.** Always recalculated |
| Lookup Tables | → check constraints, `asset_types`, and code enums |

## 8. Decisions for review

| # | Proposal | Alternative |
|---|---|---|
| **D1** | Tax years stored as the `smallint` start year (2026 = 2026/27). Easier ranges and comparisons; shown as "2026/27" | Text `'2026/27'`, as written in the original FAT-139 description |
| **D2** | State Pension, DB pensions and annuities in payment are **their own tables, not assets** (they're income rights, not capital). DB CETV is shown on the balance sheet only | Model all of them as `assets` with detail tables, as the Excel does |
| **D3** | `scenario_events.params` as Zod-validated JSONB (the only JSONB in the design) | A detail table per event type |
| **D4** | Identity on `people` (client level); facts that change (LSA used, NI years, age at death…) on `case_person_profiles`, so cloned cases keep their own history | Everything on `people` |
| **D5** | Liabilities as a single table with a few category-specific columns | Detail tables per liability category |
| **D6** | `owner_id` repeated on every table, with composite FKs, so RLS is one simple rule everywhere | `owner_id` only on top-level tables, with RLS policies joining up to the parent (slower and easier to get wrong) |
