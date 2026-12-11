# Plans a scenario creates (FAT-172): implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task by task.

**Goal:** A scenario can own new plans (a DC pension, cash account, investment or bond). They start at nil, appear only in that scenario, and can be the target of withdrawal plans and contributions. They are the receiving end for FAT-173's transfers.

**Architecture:**
- **Storage:** `assets.scenario_id` (nullable) marks a plan as the scenario's own. The repository returns every plan in the case, each with `scenarioId`.
- **Filtering:** one core function, `scenarioFacts`, drops other scenarios' plans, and the contributions into them, before the engine runs.
- **Copying:** `duplicate_scenario` and `clone_case` copy a scenario's plans and re-point what uses them.

**Spec:** docs/superpowers/specs/2026-12-10-transfers-design.md, section 1.

## Global constraints
- No hard-coded figures. A literal needs `// not-config: why`.
- Migrations go `--dry-run` first, then `--yes`, on dev (uejqscexmpenxohjungh). Then `pnpm db:types`.
- Commit trailer: Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>.
- Don't push; check in with the user at the end.

## Review focus
1. **Deleting a scenario** deletes its plans, and the contributions and events that point at them. Nothing is left dangling.
2. **Duplicating a scenario** gives the copy its own copies of the plans, with its events and contributions pointing at the copies, not the originals.
3. **Cloning a case** keeps each scenario's plans with that scenario's copy.
4. **The base, and every other scenario,** never sees, projects or warns about another scenario's plan.
5. **A scenario plan saved with a value, crystallised value, base cost or premiums** is refused: it starts at nil. Its scenario can't be changed after it's created.

### Task 1: Data
- **Migration** `supabase/migrations/20261217000000_scenario_plans.sql`:
  - `assets.scenario_id uuid null`, with `foreign key (scenario_id, case_id) references scenarios (id, case_id) on delete cascade`, and an index.
  - Check `scenario_id is null or current_value = 0`.
  - Allowed only for category pension, cash or investment. For investments, `asset_type` must be `gia`, `isa`, `lisa`, `onshore_bond` or `offshore_bond`, so not VCT, EIS or SEIS. Enforce in `check_asset_rules`, copied from its latest version.
  - **Save functions** (`save_dc_pension`, `save_cash_account`, `save_investment`, `save_bond`): read `scenario_id` from `p_asset` on insert. On update, raise if it differs from the stored one. Refuse a non-zero crystallised value, base cost or premiums when `scenario_id` is set.
  - **`duplicate_scenario`:** copy the source scenario's own assets (ownership and details too, with premiums and any segments for a bond) with `scenario_id` = the new scenario. Map old to new ids. Point the copied events' `dc_pension_id`, `investment_id` and `bond_id` at the new ids. Copy the contributions whose `asset_id` is one of those plans, onto the copies.
  - **`clone_case`:** copy `scenario_id` through its scenario id map. The copy already maps asset ids, so check that events and contributions follow.
  - Each function is copied from its latest migration; the header comment names those migrations.
- **SQL test** `supabase/tests/scenario_plans.sql`, ending "scenario plans tests: ALL PASSED". It checks:
  - insert a scenario plan with a value → error;
  - change its `scenario_id` → error;
  - VCT with a `scenario_id` → error;
  - delete the scenario → the plan, its contribution and its event are gone;
  - `duplicate_scenario` → a new plan with the new scenario id, whose event and contribution point at it;
  - `clone_case` → the plan sits on the cloned scenario.
- **Schemas** (`packages/core/src/cashflow/schemas/`):
  - `scenarioId: id.nullable()` on `DcPension`, `CashAccount`, `Investment` and `Bond`;
  - `scenarioId: id.nullable().default(null)` on their Save schemas, refined so that with a scenario the value, crystallised value, base cost and premiums are all 0 or empty ("A new plan in a scenario starts at nil: its money comes from transfers").
- **Repository and fake repository:** read and write `scenarioId`. The fake applies the same refusals and the cascade on scenario delete.
- **Tests:** the SQL test; a schema test in `tests/cashflowScenarioPlans.test.ts` for the refinement.
- `pnpm db:types`. Commit "FAT-172: plans a scenario creates (data)".

### Task 2: Facts for a scenario
- **Signature** in `packages/core/src/cashflow/projection/scenarioFacts.ts`:
  `scenarioFacts<T extends { dcPensions?, cashAccounts?, investments?, bonds?, contributions?, subscriptionLots? }>(facts: T, scenarioId: string): T`
  - Keeps plans whose `scenarioId` is null or equals `scenarioId`.
  - Drops contributions, and VCT, EIS and SEIS subscription lots, whose `assetId` / `investmentId` points at a dropped plan.
  - The engine's facts types gain an optional `scenarioId` on each plan.
- **Callers:** `src/app/cashflow/projection.ts` and `home.ts` call it before `project()`. Export it from the core index.
- **Tests** in `tests/cashflowScenarioPlans.test.ts`. A case with a base and scenario B; B owns a SIPP.
  - The base projection has no SIPP asset and no warning about it.
  - B's projection has the SIPP at 0 from the first year.
  - A £100-a-month personal contribution into B's SIPP grows it in B; the base doesn't have it and doesn't warn.
  - A drawdown plan in B on that SIPP is used.
- Commit "FAT-172: a scenario's own plans in its projection".

### Task 3: Screens
- **Assets panel:** for the open scenario, list the case's plans plus its own plans. Its own rows have the badge "New in {scenario}"; other scenarios' plans aren't listed.
- **Adding a plan:** each form (DC pension, cash account, investment, bond) has a tick box, "A new plan in {scenario} (its money comes from transfers)". When ticked:
  - the value fields (fund value, crystallised value, balance, value, base cost, premiums) are hidden and saved as nil;
  - the investment account type leaves out VCT, EIS and SEIS.
- **Editing:** the tick box is shown read-only.
- **Contributions:** the pension list offers the open scenario's own pensions too.
- **Tests** in `tests/cashflowScenarioPlansUi.test.tsx`:
  - add a SIPP ticked "A new plan in Consolidate": it's saved with that `scenarioId` and fund value 0, and its row shows "New in Consolidate";
  - in the base scenario that row isn't listed;
  - a contribution can choose it;
  - the account type list for a new scenario investment has no VCT.
- Commit "FAT-172: scenario plans on screen".

### Task 4: Docs and checks
- **Docs:**
  - `docs/cashflow/data-model.md`: "As built (FAT-172)" under assets;
  - `docs/cashflow/ui.md`: a bullet.
- **Live checks:** `test:live` gains a call that saves and reads back a scenario plan.
- **Run** tsc, vitest, db:test, test:live and build. Commit "FAT-172: scenario plans docs" with dist.
- Add a Jira comment to FAT-172, and check in with the user.
