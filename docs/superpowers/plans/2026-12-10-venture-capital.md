# VCT, EIS and SEIS (FAT-98) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build VCT, EIS and SEIS holdings with subscription lots: existing lots as case facts, and new subscriptions as scenario choices. The projection gives income tax relief (capped, carry-back), VCT dividends tax-free, and on an early sale claws back relief and applies the CGT rules.

**Architecture:**
- **Holdings:** investments with new wrappers `vct`, `eis` and `seis`, built on the GIA engine.
- **Lots:** a new `subscription_lots` table holds existing lots.
- **New subscriptions:** a new scenario event, `investment_subscription`.
- **Engine:** a pure module, `investments/ventureCapital.ts`, holds:
  - lots and matching;
  - relief allocation;
  - clawback and gain treatment.
- **Projection:** `project.ts` precomputes every year's lots before the year loop, and records the relief each lot actually gets as the years run.

**Tech Stack:** TypeScript, zod, vitest, React (Testing Library, jsdom), Supabase Postgres.

**Spec:** `docs/superpowers/specs/2026-12-10-venture-capital-design.md`

## Global Constraints

- **No hard-coded figures:** every rate, limit and holding period comes from settings, which can be overridden per year. A literal needs `// not-config: why`, or `// not-config(not a tax figure): why` when it matches a setting.
- **Settings:**
  - used: `ventureCapital.vctRate` 0.2, `vctLimit` 200,000, `eisRate` 0.3, `eisLimit` 1,000,000, `seisRate` 0.5, `seisLimit` 200,000;
  - new: `ventureCapital.vctHoldingYears` 5, `ventureCapital.eisHoldingYears` 3, `ventureCapital.seisHoldingYears` 3 (unit `years`);
  - unchanged: `eisLimitKnowledgeIntensive` stays planned (FAT-170).
- **Holdings:** one owner; no base cost asked for (saved 0).
- **Dates:** new lots are dated 6 April of their tax year. In a year, the sales come first, then the new subscriptions, so a lot is never sold in its own year.
- **Relief:**
  - a Step 6 reduction, after Section 24 and bond top-slicing and deficiency relief, and before the onshore bond's tax treated as paid;
  - never below nil;
  - order when capped: VCT, EIS, SEIS, oldest lot first;
  - lost when unused.
- **Relief withdrawn** is income tax in the sale year: its own figure and audit line, in `PersonYear.tax`.
- **On death:** no clawback. An inherited VCT stays tax-free; EIS and SEIS lots are rebased to their value then.
- **Checkpoint rule:** stop and report to the user after the plan's last task. Don't push.
- **Commits** end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **A sale bigger than the lots' share of value:** a holding worth more than its lots' cost, sold in full. The whole value is matched, every lot is closed, and no value or cost is left over. *Task 2: `sells everything across lots`.*
2. **Relief due greater than the tax due, across two schemes in one year:** VCT is relieved first and SEIS gets what's left. Each lot's `given` adds up to the reduction. *Task 2: `caps across schemes in order`.*
3. **Carry-back in the first projected year:** the relief is claimed in the subscription year, with a warning, and not lost. *Task 3: `carry-back before the projection`.*
4. **An existing lot whose claim year is projected:** relief in that year, at the lot's own rate and amount. *Task 3: `existing lot claimed in a projected year`.*
5. **Cash invariant with a subscription, relief and clawback:** the subscription is a use of cash, and the relief and clawback go through tax. *Task 3: `checkInvariants` on every scenario.*

---

### Task 1: Data — holdings, lots, the subscription choice, settings

**Files:**
- Create: `supabase/migrations/20261215000000_venture_capital.sql`, `supabase/tests/venture_capital.sql`, `packages/core/src/cashflow/schemas/subscriptionLots.ts`
- Modify:
  - `packages/core/src/cashflow/schemas/investments.ts` (wrappers, labels, `isTaxFreeWrapper` unchanged, `isOneOwnerWrapper`, new `isVentureWrapper`)
  - `schemas/scenarioEvents.ts` (`INVESTMENT_SUBSCRIPTION_TYPES`, params schema, parse)
  - `schemas/index` exports
  - `taxTables/data.ts`, `config/usage.ts`
  - `src/app/cashflow/data/repository.ts` (`subscriptionLots`), `tests/cashflow/fakeRepository.ts`
  - generated docs
- Test: `tests/cashflowVentureCapital.test.ts` (new), `tests/cashflowSchemas.test.ts`

**Interfaces:**
- Produces:
  - `INVESTMENT_WRAPPERS = ['gia','isa','lisa','vct','eis','seis']`, with labels 'VCT', 'EIS' and 'SEIS'.
  - `isVentureWrapper(w): w is 'vct'|'eis'|'seis'`.
  - `isOneOwnerWrapper` is true for isa, lisa, vct, eis and seis.
  - `SubscriptionLotSchema { id, caseId, assetId, subscriptionDate: string, amount: number, reliefRate: number|null, reliefAmount: number|null, claimTaxYear: number|null }`, and `SubscriptionLotSaveSchema`, which refines:
    - `reliefRate` set ⇒ `claimTaxYear` set ('Choose the tax year the relief was claimed in');
    - `reliefAmount` ≤ rate × amount ('The relief given can’t be more than the rate × the amount').
  - `InvestmentSubscriptionParamsSchema { amount: number>0, endTaxYear: number|null, increase: 'none'|'cpi'|'rate', increaseRate: number|null, carryBack: boolean (default false) }` and event type `'investment_subscription'`. `eventParams` returns `{ ok: true, eventType: 'investment_subscription', params }`.
  - Repository: `subscriptionLots.listAll()`, `.listByCase(caseId)`, `.save(id|null, v)` and `.delete(id)`.

- [ ] **Step 1: Write the failing tests.**
  - **Schemas (in `cashflowVentureCapital.test.ts`):**
    - a VCT holding with two owners fails with 'An ISA has one owner'. Ruling allowed: reword to 'This account has one owner' and update the ISA tests;
    - a lot with a rate and no claim year fails;
    - a relief amount of 3,001 on £10,000 at 30% fails;
    - subscription params default `carryBack` to false;
    - settings read 5, 3 and 3.
  - **`supabase/tests/venture_capital.sql`:**
    - the wrapper must match the type;
    - one owner;
    - a lot on a GIA is rejected (`subscription_lots_asset_kind`);
    - amount > 0;
    - rate between 0 and 1;
    - `claim_tax_year` is required with a rate;
    - the `investment_subscription` event check: amount > 0, `investment_id` required, `endTaxYear` ≥ trigger;
    - `clone_case` copies lots;
    - RLS: another user can't read lots.
- [ ] **Step 2: Run them.** Run `npx vitest run tests/cashflowVentureCapital.test.ts`. Expected: FAIL (no exports).
- [ ] **Step 3: Write the migration.** Follow `20261214000000_lifetime_isa.sql` and `bond_premiums`:
  - `asset_types` rows vct, eis and seis, sort order 430, 440 and 450;
  - the wrapper check;
  - the `check_asset_rules` one-owner and wrapper-type lines;
  - the `subscription_lots` table with `owner_id`/`case_id`/`asset_id` keys, as `bond_premiums`, with RLS policies, an index and a `set_updated_at` trigger;
  - a constraint trigger `subscription_lots_asset_kind`;
  - add lots to `clone_case`;
  - the `scenario_events.event_type` check, plus a new `scenario_events_investment_subscription` check.

  Then the schemas, settings, repository and fake repository.
- [ ] **Step 4: Apply and test.**
  - Run `supabase db push --remote --dry-run`, then `--yes`.
  - Run `supabase db query --remote --yes -f supabase/tests/venture_capital.sql`. Expected: "venture capital tests: ALL PASSED".
  - Run `npx vitest run tests/cashflowVentureCapital.test.ts tests/cashflowSchemas.test.ts tests/cashflowNoHardcodedConfig.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit.** Run `pnpm docs:config-keys && pnpm docs:tax-tables`, then commit "FAT-98: VCT, EIS and SEIS data".

### Task 2: Engine — lots, relief, matching and clawback (pure)

**Files:**
- Create: `packages/core/src/cashflow/investments/ventureCapital.ts` (exported from the index)
- Test: `tests/cashflowVentureCapital.test.ts`

**Interfaces:**
- Consumes: Task 1 types.
- Produces:
  - `type VentureScheme = 'vct'|'eis'|'seis'`.
  - `VentureSettings { rate: Record<VentureScheme, number>; limit: Record<…>; holdingYears: Record<…> }` and `ventureSettings(cfg)`.
  - `VentureLot { id: string; assetId: string; personId: string; scheme: VentureScheme; date: string; cost: number; held: number /* 0..1 left */; rate: number|null; claimYear: number|null; reliefGiven: number|null /* null until claimed */; newInProjection: boolean }`.
  - `newSubscriptionLots(sub: InvestmentSubscriptionFacts, scheme, personId, firstProjectedYear, rates, s): { lots: VentureLot[]; warnings: string[] }`:
    - one lot per year, dated `${y}-04-06`, cost uprated by `escalationFactor`;
    - `claimYear` is y, or y−1 when carry-back is set for eis/seis and y−1 ≥ the first projected year; otherwise y, with a warning;
    - the rate comes from the setting for year y.
  - `InvestmentSubscriptionFacts { id; investmentId; firstYear; sortOrder; params: InvestmentSubscriptionParams }`.
  - `reliefForYear(claims: VentureLot[], taxDue: number, s): { reduction: number; byLot: { lotId: string; due: number; given: number; overLimit: number }[]; byScheme: Record<VentureScheme, { due: number; given: number }>; warnings: string[] }`:
    - for new lots, the limit is checked per scheme in date order;
    - existing lots use `reliefAmount ?? rate × cost` and aren't checked against the limit;
    - the reduction is min(total due, taxDue), given VCT, then EIS, then SEIS, oldest first.
  - `sellFromLots(lots: VentureLot[], value: number, sold: number, saleDate: string, s): { parts: { lotId: string; proceeds: number; cost: number; gain: number; chargeable: boolean; allowableLoss: number; withdrawn: number; inPeriod: boolean }[]; lots: VentureLot[] }`:
    - each lot's value = value × (cost × held) ÷ Σ(cost × held);
    - take the oldest lots first;
    - `inPeriod` = saleDate < lot date + the holding years;
    - withdrawn = inPeriod ? min(reliefGiven × fraction of the lot sold, rate × proceeds) : 0;
    - VCT: never chargeable, loss 0;
    - EIS/SEIS: when relief was kept and the lot is out of its period, exempt; otherwise chargeable. On a loss, allowable loss = proceeds − (cost − relief kept).
  - `rebaseLotsOnDeath(lots, value): VentureLot[]`: cost = value × each lot's share, rate and relief cleared, so there's no clock.

- [ ] **Step 1: Write the failing tests.**
  - `relief at each rate`: £10,000 each gives 2,000, 3,000 and 5,000.
  - `capped at the tax due`: £50,000 VCT with tax £6,000 gives a reduction of 6,000, given 6,000, due 10,000.
  - `caps across schemes in order`: VCT £10,000 (due 2,000) and SEIS £10,000 (due 5,000) with tax £4,000. VCT gets 2,000 and SEIS 2,000.
  - `yearly limit across holdings`: two VCT lots of £150,000 the same year. Relief is on 200,000 (40,000), with overLimit 100,000 on the second lot and a warning.
  - `carry-back`: an EIS subscription in 2028, first projected year 2026, gives claimYear 2027. In 2026 it gives claimYear 2026 and a warning containing 'carried back'.
  - `oldest lot first`: lots of 10,000 (2020) and 10,000 (2024), value 30,000; a sale of 15,000 takes all of the 2020 lot and a third of the 2024 lot.
  - `clawback inside the period and capped`:
    - an EIS lot of £10,000 dated 2024-04-06, relief given 3,000, sold in full for 6,000 in 2026: withdrawn min(3,000, 0.3 × 6,000) = 1,800;
    - the same sold in 2027 (3 years on 6 April 2027): withdrawn 0, exempt.
  - `EIS gain chargeable inside the period; loss allowable on reduced cost`:
    - sold for 12,000 in 2025: gain 2,000, chargeable;
    - sold for 6,000: allowable loss = 6,000 − (10,000 − 1,200 kept) = −2,800.
  - `VCT gain and loss ignored`.
  - `sells everything across lots`.
  - `rebase on death`.
- [ ] **Step 2: Run them.** Run `npx vitest run tests/cashflowVentureCapital.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** in `investments/ventureCapital.ts`. Move the `ventureCapital.*` settings from planned to `usedBy ['ventureCapital']`, with a sensitivity probe for each.
- [ ] **Step 4: Run** `npx vitest run tests/cashflowVentureCapital.test.ts tests/cashflowConfigSensitivity.test.ts tests/cashflowNoHardcodedConfig.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** "FAT-98: venture capital relief, matching and clawback".

### Task 3: Projection

**Files:**
- Modify:
  - `packages/core/src/cashflow/projection/project.ts`, `projection/types.ts`, `projection/invariants.ts`
  - `tax/bonds.ts`: `bondGainsTax` takes `otherReductions` before the tax treated as paid
  - `CaseFacts`: `subscriptionLots?`
  - scenario choices: `investment_subscription`
  - `src/app/cashflow/projection.ts` (pass the lots)
  - the golden adapter in `tests/cashflowGolden.test.ts`
- Create: `tests/cashflow/golden/projection-078.json`, `projection-079.json` (signedOff null)
- Test: `tests/cashflowVentureCapital.test.ts`

**Interfaces:**
- Consumes: Task 2.
- Produces:
  - `PersonYear.ventureSubscriptions?: { lotId; assetId; scheme; amount }[]`;
  - `PersonYear.ventureRelief?: ReturnType<typeof reliefForYear>`, also on `taxDetail.ventureCapital`;
  - `PersonYear.ventureReliefWithdrawn?: number`, in `tax`;
  - `HouseholdYear.ventureSubscriptions: number`;
  - `InvestmentAssetDetail.subscribed: number`, and `sales[]` gaining `withdrawn?` and `exempt?`;
  - `IsaSaleShare` is not used for these; their sales go through `capitalGains` (chargeable parts) and a new `PersonYear.ventureSales?: { assetId; saleId; proceeds; withdrawn; exempt: boolean }[]`.
  - Lines:
    - `${year}:asset:<a>:subscribed`
    - `${year}:tax:<p>:venture-relief`
    - `${year}:tax:<p>:venture-relief-withdrawn`
    - `${year}:note:<p>:venture-*`

- [ ] **Step 1: Write the failing tests** (`run` fixture as in `cashflowLisa.test.ts`):
  - `new VCT subscription gets relief`: £20,000 a year from 2026, salary £60,000.
    - The holding's 2026 closing includes £20,000.
    - Tax is 4,000 lower than without it.
    - The reserve saves £20,000 less.
  - `relief capped and lost`: salary £20,000 and a £50,000 VCT gives a reduction equal to the tax due; the next year's tax isn't reduced.
  - `existing lot claimed in a projected year`: lot dated 2027-01-15, rate 0.3, claim year 2026, EIS. The 2026 reduction is 3,000.
  - `carry-back before the projection`: an EIS subscription in 2026 with carryBack gives relief in 2026 and a warning.
  - `carry-back into a projected year`: an EIS subscription in 2027 with carryBack reduces 2026's tax.
  - `VCT dividends tax-free`: yield 5% leaves tax unchanged, and the income shows as tax-free.
  - `early EIS sale`: subscribed 2026 for £10,000 at 30% (salary enough), growth 10%, sold all in 2027 at value 11,000.
    - Relief withdrawn 3,000 (min(3,000, 3,300)) in 2027's tax.
    - Gain 1,000 in `capitalGains`.
  - `VCT sold after 5 years`: no withdrawal and no gain.
  - `no clawback on death`: holder dies in 2027, EIS subscribed 2026. Nothing is withdrawn, and the spouse's lots are rebased.
  - `holding with no lots`: an EIS holding with no lots gets a warning, and a sale's cost is unknown (as a GIA's).
  - Every test runs `checkInvariants`.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.**
  - **Before the loop:** build all lots, existing plus new, per holding, with warnings. Keep `reliefGiven` in a map.
  - **Investment loop, for these wrappers:**
    1. sales via `sellFromLots`;
    2. growth, charges and yield via `investmentYear`, with `cost` = the lots' cost;
    3. then the new lots' money in at the start-of-year value, added before growth. Ruling allowed if the existing order makes "after sales, before growth" awkward: ledger it.
  - **Subscriptions** come out of net surplus as `lisaPaid` does.
  - **Relief:** in `personYear`, after `actual.charged` and the bond reliefs; pass `otherReductions` to `bondGainsTax`. Record `given` per lot.
  - **Clawback:** in `tax`, with an audit line.
  - **Chargeable parts** go to `capitalGains` as GIA gains do.
  - **Death:** pass on as GIA, with `rebaseLotsOnDeath` for the inheritor.
  - **Invariants:** subscriptions are counted with asset contributions; relief is already in tax.
- [ ] **Step 4: Golden cases** 078 (VCT capped relief) and 079 (EIS carried back, then sold early). Adapter output lines: `.subscribed`, `<k>.ventureRelief`, `<k>.ventureReliefWithdrawn`.
- [ ] **Step 5: Run** `npx vitest run`. Expected: all pass.
- [ ] **Step 6: Commit** "FAT-98: VCT, EIS and SEIS in the projection".

### Task 4: Screens

**Files:**
- Modify:
  - `src/app/cashflow/components/InvestmentForm.tsx`, `workspace/AssetsPanel.tsx`, `investments.ts` (summaries, `ventureTerms`)
  - `components/YearDrillDown.tsx`, `drilldown.ts`
  - `WorkspacePage.tsx` (load lots)
- Create: `src/app/cashflow/components/SubscriptionLots.tsx`, `components/NewSubscriptions.tsx`
- Test: `tests/cashflowVentureCapitalUi.test.tsx`

**Interfaces:**
- Consumes: Tasks 1 and 3.
- Produces the screen copy:
  - **Badge:** 'VCT', 'EIS', 'SEIS'.
  - **Row summary:** "{n} subscriptions, £{total} · tax-free dividends" (VCT) or "… · dividends taxed" (EIS/SEIS); "no subscriptions recorded" when there are none.
  - **Lot line:** "{date} · £{amount} · {rate}% relief, £{given} claimed {year} · clock ends {date}", or "… · no relief".
  - **New subscription line:** "Subscribe £{x} in {year}" or "Subscribe £{x} a year, {from} to {to}{, rising …}{ · carried back}".
  - **Groups:** "Subscriptions to {name}" and "New subscriptions to {name} in {scenario}".
  - **Buttons:** 'Add subscription' and 'Add new subscription'; carry-back box 'Carry back to the previous year' (EIS/SEIS only).
  - **Form note,** from settings: "{rate}% income tax relief on up to £{limit} a year, kept if held {n} years."
  - **Drill-down:**
    - card row 'Subscribed';
    - sale note 'relief withdrawn £x' or 'no relief withdrawn';
    - 'exempt' or 'chargeable gain £x';
    - tax card section 'Venture capital relief', with 'VCT relief', 'EIS relief', 'SEIS relief', 'capped at the £x of tax due', '(carried back from {year})';
    - 'Relief withdrawn'.

- [ ] **Step 1: Write the failing tests:**
  - add an EIS holding: no base cost, one owner, EIS badge;
  - add an existing lot; the line shows 'clock ends 15 January 2030';
  - add a new subscription with carry-back; the line shows ' · carried back';
  - VCT has no carry-back box;
  - drill-down card 'Subscribed +£20,000';
  - tax card 'VCT relief' '−£4,000';
  - sale year 'Relief withdrawn'.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx vitest run`. Expected: PASS.
- [ ] **Step 5: Commit** "FAT-98: VCT, EIS and SEIS screens".

### Task 5: Docs and the close-out checks

- [ ] Update `docs/cashflow/data-model.md` with "As built (FAT-98)", replacing the planned `subscription_lots` line, and `ui.md` with the screens.
- [ ] Run, all expected to pass:
  - `npx tsc -p tsconfig.cashflow.json`;
  - `npx vitest run`;
  - `pnpm db:test`;
  - `pnpm test:live`;
  - `pnpm build`.
- [ ] Commit "FAT-98: VCT, EIS and SEIS docs", add a Jira comment on FAT-98, and checkpoint with the user (don't push).
