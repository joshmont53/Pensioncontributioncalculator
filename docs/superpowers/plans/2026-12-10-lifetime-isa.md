# Lifetime ISA (FAT-97) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Lifetime ISA investment, paid into through contributions with a 25% government bonus, and withdrawn with or without the 25% charge.

**Architecture:** A LISA is an investment with wrapper `'lisa'`, reusing FAT-167's tax-free path. Contributions get a new method, `personal_no_relief`, linked to the LISA. A pure module, `contributions/lisa.ts`, works out what's paid in, the bonus and the withdrawal charge. `project.ts` adds what's paid in at the end of the year, and takes the charge from the cash reserve, in the same way as CGT.

**Tech Stack:** TypeScript and Zod (packages/core), React (src/app/cashflow), Supabase Postgres migrations, vitest.

**Spec:** `docs/superpowers/specs/2026-12-10-lifetime-isa-design.md`

## Global Constraints

- **Nothing hard-coded.**
  - Limit `isa.lifetimeLimit`, bonus `isa.lifetimeBonusRate`, charge `isa.lifetimeWithdrawalCharge`.
  - New settings: `isa.lifetimeMinContributionAge` 18, `isa.lifetimeMaxContributionAge` 50, `isa.lifetimeChargeFreeAge` 60, with per-year overrides.
  - Literal numbers need `// not-config:` comments.
- **Ages** are taken on 6 April of the tax year.
- **Payments in:** only when the client is at least the minimum age and under the maximum. They're capped at the limit, and the rest isn't paid in, with a warning.
- **Payments and bonus:** added at the end of the year, with no growth that year. The bonus isn't income.
- **The charge** is the rate × the amount withdrawn. It's taken when the owner is under the charge-free age, the reason is `other`, and the owner isn't dying that year. It's paid from the cash reserve like CGT: shown in tax, but not income tax.
- **Death** passes the LISA on with no charge, in the year of death.
- **Joint owners:** none, as for an ISA.
- **Commits** end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Commit only, don't push.

## Review Focus

1. **A contribution that escalates past £4,000.** The capped year pays £4,000 and the bonus is £1,000, with a warning once per contribution. *Task 2 test `caps escalating payments`.*
2. **Two LISA contributions for one person.** The cap is across both: the first gets priority, in order. *Task 2 test `shares the limit across contributions`.*
3. **A withdrawal in the year the owner dies**, before 60 and for "other": no charge. *Task 3 test `no charge in the year of death`.*
4. **A LISA owner who is not a client, or a LISA that isn't projected.** The contribution is left out with a warning, as pensions are. *Task 3 test `contribution to a missing LISA is left out`.*
5. **The cash invariant with a bonus and a charge.** The bonus counts as an external contribution and the charge as a use of cash. *Task 3 runs `checkInvariants` on each scenario.*

---

### Task 1: Data: settings, schemas and migration

**Files:**
- Modify: `packages/core/src/cashflow/config/` (the file defining the `isa.*` keys, and `usage.ts`). Move the three existing keys to `usedBy: ['lisa']`.
- Modify: `packages/core/src/cashflow/schemas/investments.ts`:
  - `INVESTMENT_WRAPPERS = ['gia','isa','lisa']`, with the label 'Lifetime ISA';
  - `isTaxFreeWrapper` returns true for isa and lisa;
  - add `isOneOwnerWrapper`.
- Modify: `schemas/contributions.ts`:
  - add `personal_no_relief` to `CONTRIBUTION_METHODS`, with the label 'Personal (no tax relief)';
  - add `LISA_METHODS = ['personal_no_relief']`;
  - save-schema refinements: amount basis only, no employer, no employment, not net.
- Modify: `schemas/scenarioEvents.ts`: add `reason: z.enum(LISA_WITHDRAWAL_REASONS).default('other')` to the investment sale params, with `LISA_WITHDRAWAL_REASONS = ['first_home','terminal_illness','other']`.
- Create: `supabase/migrations/20261214000000_lifetime_isa.sql`.
- Create: `supabase/tests/lifetime_isa.sql`.
- Docs: `docs/cashflow/tax-tables.md` (rows for the three ages) and `pnpm docs:config-keys`.

**Interfaces:**
- **Produces:**
  - `InvestmentWrapper` now includes `'lisa'`;
  - `ContributionMethod` now includes `'personal_no_relief'`;
  - `LisaWithdrawalReason`;
  - the setting keys above.

**Migration contents:**
- An `asset_types` row: `('lisa','investment','Lifetime ISA','economic.investmentReturn',420)`.
- The wrapper check becomes `('gia','isa','lisa')`.
- In `check_asset_rules`, the ISA one-owner rule also covers lisa, with the constraint name `asset_ownership_isa_one_owner` kept.
- On contributions:
  - drop the FK `contributions_asset_id_fkey` to `dc_pension_details`;
  - add `personal_no_relief` to `contributions_method_check`;
  - widen `contributions_needs_employment` and `contributions_gift_aid` so a `personal_no_relief` amount needs no employment.
- `contributions_check()` gains `contributions_asset_kind`:
  - pension methods must link to an asset that has `dc_pension_details`;
  - `personal_no_relief` must link to an `investment_details` row with wrapper `lisa`.

  Keep the owner and employment checks. A LISA's deletion cascades through the existing `(asset_id, case_id)` FK to assets.
- Revoke execute as before.
- `clone_case` needs no change: it already maps `asset_id` through `asset_map`.

- [ ] **Step 1:** Write the schema tests in `tests/cashflowLisa.test.ts`:
  - `InvestmentSaveSchema` accepts a lisa with one owner and rejects a joint one ("An ISA has one owner");
  - `ContributionSaveSchema` accepts `personal_no_relief` as an amount, and rejects a percent, an employer part or an employment;
  - the sale params default `reason` to `'other'`;
  - `settingNumber(resolveYearConfig(...),'isa.lifetimeMaxContributionAge') === 50`.
- [ ] **Step 2:** Run `npx vitest run tests/cashflowLisa.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement the schema and settings changes.
- [ ] **Step 4:** Run the tests. Expected: PASS. Then run `npx vitest run tests/cashflow` (the config completeness and no-hard-coded tests).
- [ ] **Step 5:** Write the migration and the SQL test (model it on `stocks_and_shares_isa.sql`). The SQL test covers:
  - a lisa saves with type lisa;
  - a joint LISA is rejected;
  - a `personal_no_relief` contribution into the LISA saves;
  - into a GIA or a DC pension it's rejected (`contributions_asset_kind`);
  - a pension contribution into a LISA is rejected;
  - deleting the LISA deletes the contribution;
  - `clone_case` copies both, linked.
- [ ] **Step 6:** Dry-run then apply: `supabase db push --remote --dry-run`, then `--yes`. Run `pnpm db:test`. Expected: all pass.
- [ ] **Step 7:** Commit "FAT-97: Lifetime ISA data".

### Task 2: Engine module, `contributions/lisa.ts`

**Files:**
- Create: `packages/core/src/cashflow/contributions/lisa.ts`, exported from the cashflow index.
- Test: `tests/cashflowLisa.test.ts`.

**Interfaces:**
- **Consumes:** `ContributionFacts` and `incomeInYear` (as `giftAid.ts` does).
- **Produces:**
  ```ts
  interface LisaSettings { limit: number; bonusRate: number; chargeRate: number; minAge: number; maxAge: number; chargeFreeAge: number }
  function lisaSettings(cfg: ResolvedYearConfig): LisaSettings
  interface LisaPayment { contributionId: string; assetId: string; requested: number; paid: number; bonus: number }
  interface LisaYear { payments: LisaPayment[]; paid: number; bonus: number; warnings: string[] }
  function lisaContributionsYear(cs: readonly ContributionFacts[], year: number, base: number, rates: RateLookup, age: number | null, s: LisaSettings): LisaYear
  function lisaWithdrawalCharge(amount: number, w: { age: number | null; reason: LisaWithdrawalReason; dying: boolean }, s: LisaSettings): number
  ```
  - Only `personal_no_relief` contributions count. Their requested amounts come from `incomeInYear`.
  - Each is capped at what's left of the limit, in order.
  - When the age is null or outside [minAge, maxAge), `paid` is 0 for all, with a warning.
  - A null age with a reason of `other` is charged.

- [ ] **Step 1:** Write the tests, with £ values and the settings `{limit:4000, bonusRate:0.25, chargeRate:0.25, minAge:18, maxAge:50, chargeFreeAge:60}`:
  - `pays in and adds the bonus`: £3,000 at 30 gives paid 3,000 and bonus 750.
  - `caps at the limit`: £5,000 gives paid 4,000, bonus 1,000 and one warning naming £1,000.
  - `caps escalating payments`: £3,900 a year with a fixed 5% from the base year gives year+1 requested 4,095, paid 4,000.
  - `shares the limit across contributions`: £3,000 and £2,000 give paid 3,000 and 1,000.
  - `ages`: at 17 paid 0 with a warning; at 18 paid; at 49 paid; at 50 paid 0 with a warning.
  - `charge`:
    - 10,000 at 45 for other gives 2,500;
    - for first_home 0; for terminal_illness 0;
    - at 60 for other 0;
    - at 45, other, dying, 0.
- [ ] **Step 2:** Run the tests. Expected: FAIL (module missing).
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit "FAT-97: Lifetime ISA bonus and withdrawal charge".

### Task 3: Projection wiring

**Files:**
- Modify: `packages/core/src/cashflow/projection/project.ts`, `projection/types.ts`, `projection/invariants.ts`.
- Modify: `tests/cashflow/golden/calculators.ts`:
  - the investments wrapper enum already exists;
  - add a `lisaContributions` input: `{ person, lisa, amount, frequency?, startTaxYear?, endTaxYear?, escalation? }`;
  - add `reason` on investment_sale params;
  - new output lines: `<id>.paidIn`, `<id>.bonus`, `<k>.lisaPaid`, `<k>.lisaBonus`, `<k>.lisaWithdrawalCharge`, `household.lisaWithdrawalCharge`.
- Create: golden cases `projection-076.json` (pays in for 3 years) and `projection-077.json` (withdraws £10,000 at 45 for other, and at 60), with `signedOff: null`.
- Fix (FAT-167 gap): in `src/app/cashflow/projection.ts`, `chartRows` and `yearSummary` add `py.isaSales` to `sales`.

**Interfaces:**
- **Consumes:** Task 2's functions; Task 1's types.
- **Produces:**
  - `PersonYear.lisaPayments?: LisaPayment[]`;
  - `PersonYear.lisaWithdrawalCharge?: number` (kept apart from `tax`, like `capitalGainsTax`);
  - `IsaSaleShare` gains `charge: number` and `reason?: LisaWithdrawalReason` (0 and absent for a stocks and shares ISA);
  - `HouseholdYear.lisaWithdrawalCharge: number`;
  - the investment year record `investment.paidIn` and `investment.bonus` (0 for others);
  - audit lines:
    - `${year}:asset:${assetId}:lisa-paid-in`;
    - `${year}:asset:${assetId}:lisa-bonus`;
    - `${year}:note:${personId}:lisa-charge:${saleId}`.

**Wiring:**
- **Routing.** In the contribution routing loop, `personal_no_relief` goes to `owner.lisaContributions` when the owner has a projected LISA with that id. Otherwise it's left out with the warning "A Lifetime ISA contribution of {name}'s goes into a Lifetime ISA that isn't projected, so it's left out."
- **Investment loop:**
  - for a lisa, after growth, add `paid + bonus` to the closing value (`contributions` on the AssetYear = paid + bonus);
  - for a sale, work out the charge with `dying = !isAlive(owner, year + 1)`, or whatever the engine's existing died-this-year test is;
  - the full proceeds go to the reserve, and the charge goes to `lisaCharge` by person.
- **Surplus:** `net -= lisaPaid + lisaCharge`. The surplus line wording says "after £X paid into Lifetime ISAs" and "after the £X Lifetime ISA withdrawal charge".
- **Household:**
  - the bonus goes in `externalContributions`;
  - the charge goes in `lisaWithdrawalCharge`;
  - the invariant `uses` adds `h.lisaWithdrawalCharge`.

- [ ] **Step 1:** Write the projection tests in `tests/cashflowLisa.test.ts`:
  - `pays in from net income with the bonus`: £4,000 a year at 30, growth 5% gives year 1 closing = opening×1.05 + 5,000, and the surplus is £4,000 lower than without it.
  - `withdrawal before 60 is charged`: proceeds in full to the reserve, charge 2,500 on `lisaWithdrawalCharge`, and the reserve closing reflects −2,500.
  - `no charge at 60`.
  - `no charge in the year of death`.
  - `contribution to a missing LISA is left out`.
  - `checkInvariants` is clean for each.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement the wiring and the chart fix.
- [ ] **Step 4:** Write golden 076 and 077 with hand workings in the style of projection-075. Run `npx vitest run tests/cashflow tests/cashflowLisa.test.ts tests/cashflowIsa.test.ts`. Expected: PASS, with 076 and 077 listed as awaiting sign-off.
- [ ] **Step 5:** Commit "FAT-97: Lifetime ISA in the projection".

### Task 4: Screens

**Files:**
- Modify:
  - `src/app/cashflow/components/InvestmentForm.tsx`: the 'lisa' option; the one-owner and no-base-cost rules use `isOneOwnerWrapper` and `isTaxFreeWrapper`;
  - `workspace/AssetsPanel.tsx`: a LISA badge, and the label "{name} Lifetime ISA";
  - `investments.ts`: the summary says "tax-free, 25% bonus";
  - `workspace/ContributionsPanel.tsx` and its contribution form;
  - `components/InvestmentSales.tsx`: *Reason* for a LISA;
  - `components/YearDrillDown.tsx`;
  - `drilldown.ts`;
  - `labels.ts`;
  - `projection.ts`: the chart.
- Test: `tests/cashflowLisaUi.test.tsx`.

**Copy:**
- **Contribution note:** "The government adds a 25% bonus, on up to £4,000 a year, from 18 until 50." The figures come from the settings.
- **Sale reason note:** "No charge from 60, for a first home (costing up to £450,000, with the account open at least 12 months) or for terminal illness. Otherwise 25% of the amount is taken off."
- **Sale summary suffix:** " (first home)" or " (terminal illness)".
- **Card rows:**
  - "Paid in" (note: "end of year, by {name}");
  - "Government bonus";
  - sale note "start of year; tax-free" or "start of year; 25% charge £X".
- **Capital row:** category "LISA withdrawal", pill "Tax-free (LISA)" or "25% charge".
- **Tax card:** the line "Lifetime ISA withdrawal charge" for each person, and "Combined Lifetime ISA withdrawal charge" in the household total.
- **Chart:** the charge goes with CGT in `cgt` / `taxWithCgt`.

- [ ] **Step 1:** Write the UI tests:
  - add a LISA (the account type is "Lifetime ISA", there's no base cost, the badge is LISA);
  - add a contribution into it from the Contributions panel (the method is fixed as Personal, there are no employer fields, and the note is shown);
  - add a sale with reason first home (the summary has " (first home)");
  - in the drill-down:
    - the card's "Government bonus" is £1,000;
    - the "LISA withdrawal" row has its pill;
    - the tax card has the charge line.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npx vitest run tests/cashflowLisaUi.test.tsx tests/cashflowInvestmentsUi.test.tsx`. Expected: PASS.
- [ ] **Step 5:** Commit "FAT-97: Lifetime ISA screens".

### Task 5: Docs and the close-out checks

- [ ] Update `docs/cashflow/data-model.md` with "As built (FAT-97)", and `ui.md` with LISA bullets.
- [ ] Run, all expected to pass:
  - `npx tsc -p tsconfig.cashflow.json`;
  - `npx vitest run`;
  - `pnpm db:test`;
  - `pnpm test:live`;
  - `pnpm build`.
- [ ] Commit "FAT-97: Lifetime ISA docs", add a Jira comment on FAT-97, and checkpoint with the user (don't push).
