# Pension transfers (FAT-173) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A scenario can transfer a DC pension, all of it or an amount, into another of the same person's pensions in a tax year, with an optional exit charge, an initial adviser fee and time out of the market, and the warnings when protections are lost.

**Architecture:**
- **Event:** a new scenario event `transfer` with two new columns, `asset_id` (the source) and `target_asset_id` (the receiver). Its params are checked by Zod, and the database checks them too.
- **Engine:** transfers are worked out each year after the opening values and before DC withdrawals and growth. A pure module turns them into per-pot flows; `growDcPot` takes those flows, and `project.ts` wires them in.
- **New figures:** `transferCharges`, `adviserFees` and `adviserFeesFromCash`. The transfers invariant becomes: out = in + charges + fees taken from the transfer.
- **Scope:** FAT-174 and FAT-175 widen the same event to investments, cash and bonds. This plan allows DC to DC only.
- **Destinations:** the receiving plan can be any of the holder's pots the scenario sees: an existing case plan (e.g. consolidating two existing pensions into one of them) or a new plan the scenario creates. Only a block transfer needs a new plan.

**Tech Stack:** TypeScript, Zod, Supabase (Postgres, PL/pgSQL), React, vitest and Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-10-transfers-design.md`, section 2 (with the Anti-goals and "What's left to the builder"). Jira FAT-173.

## Global Constraints

- **No hard-coded figures.** Every rate or limit is either a setting or law held as data. Any input limit or display literal carries `// not-config: why` or `// not-config(not a tax figure): why`.
- **The standard tax-free share** is `DC_PCLS_FRACTION` (law as data in `dcPension/rules.ts`), the share the engine already uses. The spec says "the standard share in the settings", but no such setting exists. Ledger this as a ruling.
- **"A rate is a share of what leaves the plan."** This applies to both the exit charge and the adviser fee.
- **Timing:** transfers happen at the start of the tax year, after that year's opening value and before withdrawals and growth.
- **Order:** "Sources first, then receivers, in the events' sort order." Each departure is taken from the source's opening value less the earlier departures that year. All arrivals land after every departure.
- **Months out of the market:** the money moved earns `(12 − n)/12` of the year's growth.
- **Money must not appear or vanish.** Transfers out = transfers in + `transferCharges` + `adviserFees` (fees taken from the transfer). A fee paid from cash is an outgoing from the holder's cash reserve.
- **A transfer that loses something valuable is never silent.** Warnings are listed in Task 3.
- **Deaths:** everything a death triggers goes in the year of death. An inherited pot can't be transferred.
- **Any plan can receive** (the adviser, 2026-12-10). The destination can be an existing plan or a new one. Nothing outside a block transfer may require the target to be a scenario plan.
- **Screens** need to work and be clear, not polished. Follow the existing sale and withdrawal forms.
- **Commits** end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. No push.

## Review Focus

1. **Two transfers out of one pot in a year that ask for more than it holds.** The second takes only what's left, with a warning. Test: Task 2.
2. **A chain in one year (A to B, then B to C).** B to C moves B's opening value only; A's money stays in B. Test: Task 2.
3. **An adviser fee from cash bigger than the reserve.** The reserve pays what it can; the rest is an unfunded shortfall, and every invariant still holds. Test: Task 2.
4. **A transfer in a year after the holder's death.** The pot is now inherited, so there's a warning and the transfer isn't used. Test: Task 3.
5. **Deleting the receiving plan (or the scenario).** The transfers into it go too (database cascade); none are left pointing nowhere. Test: Task 1 SQL.

---

### Task 1: The transfer event (data)

**Files:**
- Create: `supabase/migrations/20261218000000_pension_transfers.sql`
- Create: `supabase/tests/pension_transfers.sql`
- Modify: `packages/core/src/cashflow/schemas/scenarioEvents.ts`, `packages/core/src/cashflow/schemas/dcPensions.ts`
- Modify: `src/app/cashflow/data/database.types.ts` (`pnpm db:types`), `src/app/cashflow/data/repository.ts` (only if the mapping isn't generic)
- Modify: `tests/cashflow/fakeRepository.ts`
- Test: `tests/cashflowTransfers.test.ts`

**Interfaces:**
- Produces:
  - `TRANSFER_TYPES = ['transfer'] as const` and `isTransfer(t): t is 'transfer'`.
  - `TRANSFER_CHARGE_BASES = ['rate', 'amount'] as const`.
  - `TransferParamsSchema` and `type TransferParams`:
    ```ts
    {
      amount: 'all' | number;                                        // > 0
      exitCharge: { basis: 'rate' | 'amount'; value: number } | null; // default null
      adviserFee: { basis: 'rate' | 'amount'; value: number } | null; // default null
      feeFrom: 'transfer' | 'cash';                                   // default 'transfer'
      monthsOutOfMarket: number;                                      // int 0..12, default 0
      redirectContributions: boolean;                                 // default true; used only when amount is 'all'
      blockTransfer: boolean;                                         // default false; only with amount 'all'
    }
    ```
  - `ScenarioEvent.assetId` and `ScenarioEvent.targetAssetId` (`id.nullable()`).
  - A save-schema branch: `{ ...base, eventType: 'transfer', assetId: id, targetAssetId: id, triggerKind: 'tax_year' (default), triggerValue: saleYear('tax year'), params: TransferParamsSchema }`, refined so that `assetId !== targetAssetId` ("A plan can’t be transferred into itself").
  - `eventParams` handles `transfer`.
  - `DcPension.hasGuaranteedAnnuityRate: boolean` (default false), also on `DcPensionSaveSchema`.
  - `ScenarioChoice` (choices.ts) gains `assetId` and `targetAssetId`.

- [ ] **Step 1: Write the failing schema tests** in `tests/cashflowTransfers.test.ts`, `describe('the transfer event')`:

```ts
it('reads a full transfer with the defaults', () => {
  const r = eventParams({ eventType: 'transfer', params: { amount: 'all' } });
  expect(r).toEqual({ ok: true, eventType: 'transfer', params: { amount: 'all', exitCharge: null, adviserFee: null, feeFrom: 'transfer', monthsOutOfMarket: 0, redirectContributions: true, blockTransfer: false } });
});
it('refuses a block transfer of an amount, 13 months out, a negative fee and a plan into itself', () => {
  expect(eventParams({ eventType: 'transfer', params: { amount: 10_000, blockTransfer: true } }).ok).toBe(false);
  expect(eventParams({ eventType: 'transfer', params: { amount: 'all', monthsOutOfMarket: 13 } }).ok).toBe(false);
  expect(eventParams({ eventType: 'transfer', params: { amount: 'all', adviserFee: { basis: 'amount', value: -1 } } }).ok).toBe(false);
  expect(ScenarioEventSaveSchema.safeParse({ caseId: A, scenarioId: A, eventType: 'transfer', assetId: A, targetAssetId: A, triggerValue: 2027, params: { amount: 'all' } }).success).toBe(false);
});
it('saves a DC pension’s guaranteed annuity rate, false by default', () => { /* DcPensionSaveSchema.parse(...).hasGuaranteedAnnuityRate */ });
```

Also a fake-repository test: `scenarios.duplicate` remaps a transfer's `assetId` and `targetAssetId` through the copied scenario plans; deleting a DC pension deletes the transfers from it or into it.

- [ ] **Step 2: Run** `npx vitest run tests/cashflowTransfers.test.ts`. Expected: FAIL (`transfer` isn't an event type).

- [ ] **Step 3: Write `supabase/tests/pension_transfers.sql`** in the style of `supabase/tests/scenario_plans.sql` (same header, `reset role; select 'pension transfers tests: ALL PASSED' as result;`). Cases:
  - A transfer between two of Ann's existing (case) pots saves, and so does one into a new scenario plan of hers.
  - It's refused when:
    - `target_asset_id` is null;
    - source = target;
    - it goes to Bob's pot (`scenario_events_transfer_pot_holder`);
    - the source or target is a cash account (`scenario_events_transfer_kind`);
    - it goes to another scenario's plan (`scenario_events_transfer_scenario`);
    - it's a block transfer into a case plan (`scenario_events_transfer_block`);
    - `params.amount` is `0`.
  - Deleting the receiving scenario plan deletes the event.
  - `duplicate_scenario` copies the event, pointing at the copied plan.
  - `clone_case` copies it, pointing at the cloned plans.
  - `has_guaranteed_annuity_rate` saves through `save_dc_pension`.

- [ ] **Step 4: Write the migration** `20261218000000_pension_transfers.sql`:
  - **New columns on `scenario_events`:** `asset_id uuid` and `target_asset_id uuid`. Each has a foreign key `(…, case_id)` to `assets (id, case_id)`, on delete cascade, and each is indexed.
  - **Event type:** add `'transfer'` to `scenario_events_event_type_check`.
  - **Constraint `scenario_events_asset_only`:** `asset_id` and `target_asset_id` are set only for `'transfer'`.
  - **Constraint `scenario_events_transfer`:**
    - both set and different;
    - the other typed ids null;
    - `trigger_kind = 'tax_year'` and the year between 2000 and 2100;
    - `params->>'amount' = 'all'` or `(params->>'amount')::numeric > 0`.
  - **Constraint trigger `scenario_events_transfer_rules`** (deferrable, initially deferred, like `check_asset_rules`). It raises with these names:
    - `scenario_events_transfer_kind`: both are DC pensions (`dc_pension_details`). FAT-174 widens this.
    - `scenario_events_transfer_pot_holder`: both have the same single owner in `asset_ownership`.
    - `scenario_events_transfer_scenario`: each plan's `scenario_id` is null or the event's.
    - `scenario_events_transfer_block`: `params->>'blockTransfer' = 'true'` needs a target with `scenario_id` set.
  - **`dc_pension_details`:** add `has_guaranteed_annuity_rate boolean not null default false`. `save_dc_pension` reads `p_details->>'hasGuaranteedAnnuityRate'`. Recreate it from its latest definition in `20261217000000_scenario_plans.sql`.
  - **`duplicate_scenario`:** copy `asset_id` and `target_asset_id`, remapped through `asset_map` (or kept as they are when not in the map).
  - **`clone_case`:** a `transfer` branch inserting with both remapped.
  - Update the table and column comments.

- [ ] **Step 5: Apply and test the database.**
  - `supabase db push --remote --dry-run`, then `--yes`.
  - `supabase db query --remote --yes -f supabase/tests/pension_transfers.sql`. Expected: `pension transfers tests: ALL PASSED`.
  - `pnpm db:types`.

- [ ] **Step 6: Implement the Zod and fake-repository changes** from the Interfaces block.
  - Limits: `TRANSFER_CHARGE_RATE_MAX = 1` and `TRANSFER_MONTHS_MAX = 12`, each with a `not-config` comment.
  - Messages: "Enter the amount to transfer", "Enter the exit charge", "Enter the adviser fee", "Months out of the market must be 0 to 12", "A block transfer moves everything".
  - Fake repository:
    - `makeScenarioEvent` defaults `assetId: null` and `targetAssetId: null`;
    - `makeDcPension` defaults `hasGuaranteedAnnuityRate: false`;
    - `duplicate` remaps both columns;
    - deleting a DC pension filters out events with either column pointing at it.

- [ ] **Step 7: Run** `npx vitest run tests/cashflowTransfers.test.ts`, then `npx tsc -p tsconfig.cashflow.json`. Expected: PASS and no errors.

- [ ] **Step 8: Commit.**
  ```bash
  git add supabase packages/core/src/cashflow/schemas src/app/cashflow/data tests/cashflow/fakeRepository.ts tests/cashflowTransfers.test.ts
  git commit -m "FAT-173: the transfer event (data)"
  ```

### Task 2: Moving money between pots (engine)

**Files:**
- Create: `packages/core/src/cashflow/transfers/pensionTransfers.ts` (export it from `index.ts`)
- Modify: `packages/core/src/cashflow/dcPension/fund.ts` (`DcStartOfYearFlows`, `growDcPot`)
- Modify: `packages/core/src/cashflow/projection/project.ts`, `projection/types.ts`, `projection/invariants.ts`
- Test: `tests/cashflowTransfers.test.ts` (`describe('moving money')`)

**Interfaces:**
- Consumes: `TransferParams`, `isTransfer`, and `ScenarioChoice.assetId` / `targetAssetId` from Task 1.
- Produces:
  - `type Parts = { crystallised: number; uncrystallised: number }`.
  - `transferCosts(moved: number, p: Pick<TransferParams, 'exitCharge' | 'adviserFee' | 'feeFrom'>): { exitCharge: number; adviserFee: number; fromTransfer: number; fromCash: number; arrives: number; capped: boolean }`. A rate is applied to `moved`. The exit charge comes first. A fee from the transfer is limited to `moved − exitCharge` (`capped` is then true). `arrives = moved − exitCharge − fromTransfer`.
  - `splitParts(available: Parts, amount: number): Parts`, in proportion to each part.
  - `DcStartOfYearFlows.transfers?: { in: Parts; out: Parts; outOfMarket: Parts }`. `outOfMarket` is Σ arrival × n / 12, per part.
  - `growDcPot`: `invested = opening − out + in − withdrawals ± crystallised` and `growth = (invested − outOfMarket) × rate`. Charges are unchanged.
  - `DcTransferYear`:
    ```ts
    {
      eventId: string; direction: 'out' | 'in'; otherAssetId: string; otherLabel: string;
      gross: number; arrives: number; crystallised: number; uncrystallised: number;
      exitCharge: number; adviserFee: number; feeFrom: 'transfer' | 'cash';
      monthsOutOfMarket: number; block: boolean;
    }
    ```
    `DcPensionAssetDetail.transfers?: DcTransferYear[]`.
  - New `HouseholdYear` fields: `transferCharges`, `adviserFees` (taken from transfers) and `adviserFeesFromCash` (also counted in `outgoings`).
  - `PersonYear.adviserFeesFromCash?: number`.
  - The `transfers-balance` invariant: Σ transfersOut = Σ transfersIn + transferCharges + adviserFees.

- [ ] **Step 1: Write the failing tests.** Engine-level: `project()` with the fixtures of `tests/cashflowDcWithdrawals*.test.ts`, run through `checkInvariants` (expect `[]` in every test).
  - **`transferCosts`:**
    - `transferCosts(60_000, { exitCharge: { basis: 'rate', value: 0.02 }, adviserFee: { basis: 'rate', value: 0.01 }, feeFrom: 'transfer' })` → `{ exitCharge: 1_200, adviserFee: 600, fromTransfer: 600, fromCash: 0, arrives: 58_200, capped: false }`.
    - The same with `feeFrom: 'cash'` → `arrives 58_800`, `fromCash 600`.
    - `transferCosts(1_000, { exitCharge: { basis: 'amount', value: 800 }, adviserFee: { basis: 'amount', value: 500 }, feeFrom: 'transfer' })` → `adviserFee 200`, `arrives 0`, `capped true`.
  - **`moves everything at the start of the year, before growth`:**
    - Old pot £100,000 at 5% growth and 1% charge moves everything in 2026 to a scenario plan at 5% and 0.5%, with a 1% adviser fee from the transfer.
    - Old pot: `transfersOut 100_000`, closing 0.
    - New plan: `transfersIn 99_000`, growth 4,950, charges 519.75, closing 103,430.25.
    - `household.adviserFees 1_000`, `transferCharges 0`.
  - **`keeps the parts apart`:** £100,000 with £40,000 crystallised; £50,000 moved. The receiver gets £20,000 crystallised and £30,000 uncrystallised.
  - **`months out of the market`:** as the first engine test with no fee and 3 months out. The receiver's growth is 100,000 × 5% × 9/12 = 3,750.
  - **`an adviser fee from cash`:** a £3,000 fee comes off Ann's reserve. `household.adviserFeesFromCash 3_000`, also in `outgoings`. `PersonYear.adviserFeesFromCash 3_000`. Every invariant holds, including when the reserve is £0 (a £3,000 unfunded shortfall). (Review Focus 3.)
  - **`two transfers asking for more than the pot`:** £50,000 from a £70,000 pot to new plan X, then £50,000 to new plan Y, in sort order. Y gets £20,000, with the warning "The transfer from Old to Y in 2026/27 asks for £50,000, but only £20,000 is left: £20,000 is moved." (Review Focus 1.)
  - **`a chain in one year`:** A to B, then B to C, both 'all', in 2026. B's opening value goes to C; A's money stays in B. (Review Focus 2.)
  - **`consolidation`:** three pots into one new plan. The receiver's `transfers` has three `in` entries, and `transfersIn` is their sum.
  - **`into an existing pot`:** Ann's existing pots: Old £40,000 (1% charge) and Main £100,000 (0.5% charge), both growing at 5%. Old moves everything into Main in 2027, with no costs.
    - In 2027, Main's opening value is its own 2026 closing value. It then has `transfersIn` equal to Old's 2027 opening value, and grows and is charged on both together at Main's own rates.
    - Old closes at 0.
    - Main's withdrawal plan and contributions carry on as before.

- [ ] **Step 2: Run** `npx vitest run tests/cashflowTransfers.test.ts`. Expected: the new tests FAIL.

- [ ] **Step 3: Implement `pensionTransfers.ts`.** `transferCosts`, `splitParts`, and `dcTransfersForYear`:
  ```ts
  dcTransfersForYear(
    year: number,
    events: readonly DcTransferFacts[],
    pots: readonly { id: string; label: string; opening: Parts }[],
  ): {
    flows: Map<string, { in: Parts; out: Parts; outOfMarket: Parts }>;
    entries: Map<string, DcTransferYear[]>;
    fees: { personId; fromTransfer; fromCash; exitCharge }[];
    warnings: string[];
  }
  ```
  - `DcTransferFacts = { id; sourceId; targetId; year; sortOrder; params: TransferParams }`.
  - It applies the Global Constraints' order rule. It's a pure function, with no settings.

- [ ] **Step 4: Wire it into `project.ts`.**
  - Read `transfer` events next to the DC plans (line ~1200). A transfer that can't be read gives "A transfer couldn’t be read (…), so it isn’t used."
  - Each year, before "DC pension withdrawals", call `dcTransfersForYear` with each living holder's pots.
  - Withdrawals use the post-transfer parts.
  - `growDcPot` gets `flows.transfers`; the pot's `AssetYear` gets `transfersIn`/`transfersOut` and `dcPension.transfers`.
  - Audit lines: `${year}:asset:${assetId}:transfer-out:${eventId}` and `:transfer-in:${eventId}`.
  - Fees from cash come off the holder's `net` in the reserve settlement. They're added to `outgoings`, and the surplus explanation says "after £X of adviser fees".
  - Fill in the three household fields and update `transfers-balance`.
  - The death passing (line ~2437) runs after transfers in the same year, so a transfer in the holder's final year goes first. That's within the death-year rule.

- [ ] **Step 5: Run** `npx vitest run tests/cashflowTransfers.test.ts tests/cashflowInvariants*.test.ts`, then the whole suite. Expected: PASS. Existing goldens are unchanged.

- [ ] **Step 6: Commit** "FAT-173: moving money between pensions".

### Task 3: What a transfer stops, redirects and loses (engine)

**Files:**
- Modify: `packages/core/src/cashflow/projection/project.ts`, `packages/core/src/cashflow/transfers/pensionTransfers.ts`, `packages/core/src/cashflow/dcPension/fund.ts` (`DcPensionFacts` gains `hasGuaranteedAnnuityRate?` and `scenarioId?`)
- Test: `tests/cashflowTransfers.test.ts` (`describe('what a transfer stops and loses')`)

**Interfaces:**
- Consumes: Task 2's `dcTransfersForYear` and `DcTransferFacts`.
- Produces:
  - `transferChecks(t: DcTransferFacts, source: DcPensionFacts & { personId }, target: DcPensionFacts & { personId }, others: readonly DcTransferFacts[]): { use: boolean; block: boolean; warnings: string[] }`. It's in `pensionTransfers.ts`, uses `DC_PCLS_FRACTION`, and is pure.
  - `redirectedPot(potId: string, year: number, redirects: readonly { from: string; to: string; year: number }[]): string`. It follows a chain.

- [ ] **Step 1: Write the failing tests.** `{Name}` is the holder's full name, `{Old}` and `{New}` the providers, `{year}` like 2027/28. Pin the warnings exactly:
  - **`stops the source’s withdrawal plans after a full transfer`:**
    - The source has a drawdown plan; it's transferred in full in 2028.
    - From 2028 there are no withdrawals from it.
    - A note line, label "Withdrawals stop", says "{Old}’s withdrawal plans stop: everything was transferred to {New} in 2028/29."
  - **`contributions follow the money`:**
    - A £5,000 personal contribution to the source; full transfer in 2027.
    - From 2027 the receiver gets it and the source stays at 0.
    - With `redirectContributions: false` the source gets it again (it reopens).
    - A chain A to B (2027), then B to C (2028), sends A's contributions to C from 2028.
  - **`protected tax-free cash and pension age are lost`:** the source has `tfcRate 0.4` and `protectedPensionAge 55`; a full transfer goes to a case plan. Warnings:
    - "{Name}’s transfer from {Old} to {New} in {year} loses its protected tax-free cash of 40%: the money moved gets the standard 25%."
    - "{Name}’s transfer from {Old} to {New} in {year} loses its protected pension age of 55."
  - **`a block transfer keeps them`:** the same into a new scenario plan with no other transfers in, and `blockTransfer: true`.
    - No warnings.
    - The new plan's TFC is 40% of what's crystallised (via a `dc_tfc_only` plan on it).
    - Its access date uses age 55.
    - With a second transfer into the same plan: "The transfer from {Old} to {New} is marked as a block transfer, but {New} has other money transferred in: it’s treated as an ordinary transfer." The protections are then lost, with the warnings above.
  - **`a guaranteed annuity rate is always lost`:** "{Name}’s transfer from {Old} to {New} in {year} loses the guaranteed annuity rate on {Old}." This appears for a block transfer too.
  - **`money into a pot with its own protection`:** the target has `tfcRate 0.3`. Warning: "{New} has its own protected tax-free cash or pension age: the projection applies it to the money transferred in from {Old} too, which may overstate it."
  - **`an inherited pot isn’t transferred`:** Ann dies in 2030 (final year); Bob inherits. A transfer from that pot in 2031 gives "A transfer from {Old} in 2031/32 isn’t used: inherited pensions can’t be transferred yet." Nothing moves. (Review Focus 4.)
  - **`plans outside this scenario`:** "A transfer from {Old} isn’t used: its receiving plan isn’t in this scenario." No throw.

- [ ] **Step 2: Run it.** Expected: FAIL.

- [ ] **Step 3: Implement.**
  - **Block transfers** are worked out once, before the pots are built (line ~1219). A valid block's receiver is built with the source's `tfcRate` and `protectedPensionAge`, so its access date and plan schedules use them.
  - **After a full transfer** (amount 'all'), the source's `plans` become `[]` from that year, with the note line.
  - **Redirects** go into a list, and the pot loop's contributions filter matches `redirectedPot(c.assetId, year, redirects) === f.id`.
  - **Warnings** are pushed once per event.
  - **The source after its holder's death:** it's found among the pots with `inheritedFrom` set, or not found once passed. Give the inherited warning.

- [ ] **Step 4: Run** the file and then the whole suite. Expected: PASS.

- [ ] **Step 5: Commit** "FAT-173: what a pension transfer stops and loses".

### Task 4: Golden cases

**Files:**
- Modify: `tests/cashflow/golden/calculators.ts`
- Create: `tests/cashflow/golden/projection-082.json`, `projection-083.json`

**Interfaces:**
- Consumes: Tasks 1–3.
- Produces:
  - **Calculator input:**
    - `dcPensions[]` gains `scenarioPlan?: boolean` (sets `scenarioId` to the golden's scenario) and `hasGuaranteedAnnuityRate?: boolean`.
    - `scenarioChoices` gains `{ type: 'transfer', from: string, to: string, year: number, params }`.
  - **Calculator outputs:** `<pot>.transfersIn`, `<pot>.transfersOut`, `household.transferCharges`, `household.adviserFees`, `household.adviserFeesFromCash`.

- [ ] **Step 1: Write both goldens** in the format of `projection-081.json`, with phase "3k" and `signedOff: null` (signed off in FAT-176), each with workings and sources.
  - **082, "Three DC pots consolidated into a cheaper new plan":**
    - Ann, born 1971-04-06. Every pot grows at its own 5%.
    - Pots: `a` £100,000 at a 1.5% charge, `b` £60,000 at 1.2%, `c` £40,000 at 1.0%. `new` is a scenario plan at a 0.5% charge.
    - All three move everything in 2026, each with a 1% adviser fee from the transfer; `b` also has a 2% exit charge.
    - Expected:
      - `a.closing 0`, `b.closing 0`, `c.closing 0`;
      - `a.transfersOut 100000`, `new.transfersIn 196800`, `new.closing 205606.8`;
      - `household.transferCharges 1200`, `household.adviserFees 2000`.
    - Workings give the base by hand: £103,425 + £62,244 + £41,580 = £207,249. The scenario is £1,642.20 behind in the first year (costs of £3,200), with yearly charges of £1,033.20 against £2,751.
  - **083, "A transfer that loses protected tax-free cash":**
    - Ann, born 1966-04-06. `old` is £100,000 with `tfcRate 0.4`, at 0% growth and no charge. It moves everything in 2026 to `new`, a scenario plan.
    - A `dc_tfc_only` plan on `new` at 60 crystallises it all. Check the params name against `DcTfcOnlyParamsSchema`.
    - Expected: `new.taxFreeCash 25000`, `new.crystallised 75000`, `old.closing 0`, `ann.lumpSumAllowanceUsed 25000`.
    - Workings: kept in `old`, the protected 40% would have given £40,000.

- [ ] **Step 2: Run** `npx vitest run tests/cashflowGolden.test.ts`. Expected: FAIL until the calculator supports the new input.

- [ ] **Step 3: Extend `calculators.ts`** as in the Interfaces block.

- [ ] **Step 4: Run** the golden tests. Expected: PASS. A mismatch is a bug in the engine or the hand calculation; never change the expected figure to match.

- [ ] **Step 5: Commit** "FAT-173: pension transfer golden cases".

### Task 5: Screens

**Files:**
- Create: `src/app/cashflow/transfers.ts` (helpers, no components) and `src/app/cashflow/components/DcTransfers.tsx`
- Modify: `src/app/cashflow/workspace/PensionsPanel.tsx`, `src/app/cashflow/components/DcPensionForm.tsx`, `src/app/cashflow/dcPensions.ts` (summary), `src/app/cashflow/components/YearDrillDown.tsx`, `src/app/cashflow/drilldown.ts`
- Test: `tests/cashflowTransfersUi.test.tsx`

**Interfaces:**
- Consumes: the Task 1 schemas and the Task 2 `DcTransferYear` and household fields.
- Produces:
  - `transfersFor(events, scenarioId, dcPensionId): ScenarioEvent[]`.
  - `transferSummary(e: ScenarioEvent, pots: Pick<DcPension, 'id' | 'provider'>[]): string`.

- [ ] **Step 1: Write the failing UI tests** (pattern: `tests/cashflowScenarioPlansUi.test.tsx`).
  - **Summaries:**
    - `transferSummary` → "Transfer everything to New SIPP in 2027/28 · exit charge 2% · adviser fee £1,500 from cash · 3 months out of the market · contributions follow".
    - And "Transfer £20,000 to New SIPP in 2027/28".
  - **Under a pot in Consolidate:**
    - The group "Transfers from Old plan in Consolidate" has *Add transfer*.
    - The form has *To*: Ann's other pots the scenario sees, existing case plans and the scenario's new plans alike (a test checks both are offered), but not Bob's or the pot itself. *Tax year*, *Transfer* (Everything / An amount), *Exit charge* (None / % / £), *Adviser fee* (None / % / £), *Fee paid from* (The transfer / Cash), *Months out of the market* and *Contributions follow the money* (shown for Everything, on by default).
    - *Block transfer* is shown only for Everything into a scenario plan from a pot with protected tax-free cash or pension age.
    - Saving calls `scenarioEvents.save(null, { eventType: 'transfer', assetId: old.id, targetAssetId: sipp.id, triggerValue: 2027, params: { amount: 'all', … } })`.
  - **DC pension form:** a *Guaranteed annuity rate* switch saves `hasGuaranteedAnnuityRate: true`. The row summary adds "guaranteed annuity rate".
  - **Drill-down,** for the Task 2 first engine case:
    - The old pot's card has "Transferred out to New SIPP" −£100,000, with the note "£1,000 adviser fee taken from it".
    - The new plan's card has "Transferred in from Old plan" +£99,000.
    - "Inherited" and "Passes on at death" show only what isn't a transfer.
  - **Summary tab:** with a fee from cash, *Outflows by category* has "Adviser fees" and the *Total outflows* note says "Gift Aid donations and adviser fees" (or "adviser fees" alone).

- [ ] **Step 2: Run** `npx vitest run tests/cashflowTransfersUi.test.tsx`. Expected: FAIL.

- [ ] **Step 3: Implement.**
  - `DcTransfers` follows `DcWithdrawalPlans`: the group, rows with Edit and Delete, and an inline form. The tax-year dropdown is the one the investment sale form uses, with ages.
  - `PensionsPanel` renders it under each pot when a scenario is open, passing the holder's other visible pots.
  - `DcPotCard` adds the transfer rows from `dcPension.transfers`.
  - `yearCash` / the Summary use `household.adviserFeesFromCash`.

- [ ] **Step 4: Run** the UI tests and the whole suite. Expected: PASS.

- [ ] **Step 5: Commit** "FAT-173: pension transfers on screen".

### Task 6: Docs and checks

- [ ] **Docs:**
  - `docs/cashflow/data-model.md`: "As built (FAT-173)" under section 4.6 (scenario events), covering the columns, constraints, trigger, params, `has_guaranteed_annuity_rate` and the engine rules.
  - `docs/cashflow/ui.md`: a section "Pension transfers (FAT-173)".
- [ ] **Live checks:** `tests/live/cashflowLiveQueries.test.ts` gains:
  - `scenarioEvents.save (a pension transfer with charges and fees, FAT-173)`;
  - `dcPensions.save (a guaranteed annuity rate, FAT-173)`.
- [ ] **Run:**
  - `npx tsc -p tsconfig.cashflow.json`
  - `npx vitest run`
  - `pnpm db:test`
  - `pnpm test:live`
  - `pnpm build`

  Expected: all pass. Commit "FAT-173: pension transfers docs" with `dist`.
- [ ] **Wrap-up:** a Jira comment on FAT-173, then the self-review and ledger rulings. Check in with the user, who tests the signed-in screens and reviews goldens 082 and 083.
