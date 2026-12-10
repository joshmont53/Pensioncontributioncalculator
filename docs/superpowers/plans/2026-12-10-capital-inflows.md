# Capital inflows, Scottish warning and Phase 3j sign-off: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task by task.

**Goal:** Gifts, inheritances and protection payouts become capital inflows, kept out of income, shown on the chart and paid into the cash reserve. Add one Scottish warning per case, an inflow checklist, and golden cases 080 and 081.

**Architecture:** Income records keep their shape. A new type, `protection_payout`, joins `gift_received` and `inheritance_received` as capital (`isCapitalInflow`). The engine takes these records out of `personYear` and pays them into the receiver's cash reserve, recording them on `PersonYear.capitalInflows` and `HouseholdYear.capitalInflows`; the latter is a new source in the cash-conservation check.

**Spec:** docs/superpowers/specs/2026-12-10-capital-inflows-design.md

## Global constraints
- No hard-coded figures. Every literal is a setting or is marked `// not-config: why`.
- Checkpoint with the user at the end; don't push.
- Commit trailer: Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

## Review focus
1. An inflow in a year of shortfall reduces the shortfall; it isn't lost.
2. An inflow for a client after their death isn't paid; there's a warning, as for income.
3. A regular gift (monthly) is the yearly total.
4. The chart total stays gross + inflows; tax isn't affected.
5. The Scottish warning appears once, not once per year.

### Task 1: Data
- Migration `supabase/migrations/20261216000000_protection_payout.sql`: add `protection_payout` to the `incomes.income_type` check.
- `INCOME_TYPES` gains `protection_payout`; `CAPITAL_INFLOW_TYPES = ['gift_received','inheritance_received','protection_payout']`; add `isCapitalInflow`.
- Labels in `src/app/cashflow/labels.ts`:
  - payout label 'Protection payout', with the hint "Life cover, critical illness or an individual income protection claim: not taxed. Group income protection paid through payroll is taxable: use Other taxable income.";
  - the gift, inheritance and payout hints add "Not income: shown apart on the chart and paid into the cash reserve.";
  - the `other_*` hints say to confirm the treatment with the client.
- SQL test `supabase/tests/capital_inflows.sql`. Regenerate types. Test: the schema test that compares the lists still passes.
- Commit "FAT-99: protection payout income type".

### Task 2: Engine
- Tests in `tests/cashflowCapitalInflows.test.ts`:
  - an inheritance of £100,000 in 2027: gross income unchanged, the reserve's contributions +100,000, `people[0].capitalInflows` `[{incomeId, incomeType:'inheritance_received', amount:100000}]`, `household.capitalInflows` 100000, line `2027:inflow:<incomeId>`;
  - a monthly gift of £500: 6,000 a year;
  - an inflow covers a shortfall: unfundedShortfall falls by it;
  - `other_tax_free` stays in gross income;
  - one Scottish warning for 2 years with a Scottish client: `/Scottish income tax isn’t calculated yet/`, counted once.
- `PersonYear.capitalInflows?: CapitalInflowYear[]`, `HouseholdYear.capitalInflows: number`; invariants add `capitalInflows` to sources (money in).
- Golden adapter outputs `<k>.capitalInflows`. Golden cases `projection-080` (an inheritance) and `projection-081` (other taxable £5,000 on a £30,000 salary).
- Commit "FAT-99: capital inflows in the projection; one Scottish warning".

### Task 3: Screens
- Tests in `tests/cashflowCapitalInflowsUi.test.tsx`:
  - `chartRows` `inflows` 100000 in 2027, with `gross` unchanged;
  - chart tooltip 'Gifts, inheritances and payouts';
  - the Income detail section 'Inflows · not income' with 'Inheritance received' and a total;
  - the Summary card row 'Gifts, inheritances and payouts' '+£100,000';
  - the income form offers 'Protection payout' with its hint.
- Implementation: a chart band (its own colour), `yearCash.inflows`, and the drill-down rows.
- Commit "FAT-99: capital inflows on screen".

### Task 4: Checklist, docs and sign-off
- `docs/cashflow/inflow-checklist.md`: the prototype's sections (earned, business, property, investment, pension, disposals, gifts, inheritance, insurance payouts, other) → our types → treatment → the test.
- Update the data-model and ui docs, and add a note on FAT-111.
- Run tsc, vitest, db:test, test:live and build. Commit "FAT-99: inflow checklist and docs" (with dist).
- Add a Jira comment, then check in with the user for sign-off of goldens 075 to 081.
