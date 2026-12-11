# Cash and bond transfers (FAT-175) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Transfers between cash accounts, from ordinary cash into an ISA, and between investment bonds (surrender to a new provider, or assignment to a spouse), on the existing `transfer` event.

**Architecture:** Cash moves join FAT-174's `investmentTransfersForYear`, which already treats cash accounts as plans. Bond moves get their own pure module, `transfers/bondTransfers.ts`, worked out before the year's bond loop, in the same "sources first, then receivers" order. The projection then:
- runs a surrendered bond's full surrender through `bondYear` (the chargeable event FAT-94/95 already handle) and pays what's left as a new premium on the receiving bond;
- for an assignment, moves the whole policy state to the spouse's bond.

**Tech Stack:** TypeScript, zod, vitest, Supabase (Postgres migrations + SQL tests), React.

**Spec:** `docs/superpowers/specs/2026-12-10-transfers-design.md`, section 4 (plus Goals and Anti-goals).

## Global Constraints

- Money must not appear or vanish: in the year of a transfer, what leaves a plan arrives in the other, less the exit charge and any fee taken from it (the `transfers-balance` invariant).
- No rate or limit is hard-coded. The ISA allowance comes from `isa.annualLimit`, and the bond allowance from `bonds.allowanceRate`/`bonds.allowanceYears`. Any literal needs `// not-config: why` (or `not-config(not a tax figure)`).
- A transfer that loses something is never silent: each gets a warning.
- Everything caused by a death goes in the year of death.
- Transfers run on 6 April, before withdrawals and growth: sources first, then receivers, in the events' sort order.
- Copy follows the existing transfer form and its warnings.

## Calls for the adviser (to agree before building)

1. **Cash to cash:** only between ordinary (non-ISA) accounts with the same owners and shares. Cash ISA to cash ISA is already covered (FAT-174). Cash ISA to ordinary cash isn't a transfer: it's a withdrawal, so it's refused.
2. **Ordinary cash into a cash ISA or ISA:** included, and treated like Bed and ISA without the CGT. It's a subscription that uses the ISA allowance; the amount is what goes in, and "everything" means the rest of the allowance. The receiving ISA's holder must own the account (alone or jointly), and only their share of a joint account is moved.
3. **Bond surrender (moving provider):**
   - always the whole bond, into a bond with the same owners and shares (an existing one as a top-up, or one new in the scenario);
   - the exit charge comes off the surrender value, so the chargeable event's gain is on what the provider pays out; the adviser fee isn't deductible;
   - what arrives is a premium on the receiving bond on 6 April, with its own 5% allowance;
   - the premium buys as many segments as the surrendered bond held, unless the adviser enters a number;
   - the surrendered bond's own withdrawals that year aren't taken, with a warning (you don't take a withdrawal the day you surrender).
4. **Bond assignment to a spouse:**
   - always the whole bond, from one client to the other, into a bond new in the scenario with no premiums of its own and no other money transferred into it;
   - it takes the value, premiums, segments, withdrawals to date, gains taxed and allowance history; there's no chargeable event;
   - no exit charge or months out of the market; an adviser fee is paid from cash only;
   - the model treats the bond's owners as the lives assured, so after the assignment the spouse is the life assured. A bond written on the assignor's single life would really end on their death; this is shown as a warning.

## Review Focus

1. **A bond that's both a source and a receiver in one year** (A into B, B into C): B surrenders its opening value and A's money arrives in B afterwards. Test: B ends the year holding only A's money.
2. **A top-up into a bond with segments already cashed in:** the new premium's allowance must count in full, not at the reduced share. Test: the allowance after a top-up into a bond that's cashed half its segments.
3. **A surrender in the year the owner dies:** the transfer happens on 6 April, the death at the end of the year, so the death's chargeable event is on the receiving bond. Test: the year's events.
4. **An assignment and the assignor's death in the same year:** the bond is the spouse's from 6 April, so no death event for it. Test.
5. **Cash into an ISA from a joint account:** only the ISA holder's share moves, and the account is re-shared. Test.

---

### Task 1: Which plans can transfer (data)

**Files:**
- Modify: `packages/core/src/cashflow/schemas/scenarioEvents.ts`, `packages/core/src/cashflow/transfers/investmentTransfers.ts`
- Create: `supabase/migrations/20261220000000_cash_and_bond_transfers.sql`, `supabase/tests/cash_and_bond_transfers.sql`
- Test: `tests/cashflowCashBondTransfers.test.ts`

**Interfaces:**
- Produces:
  - `TRANSFER_METHODS = ['in_specie','cash','surrender','assign_to_spouse']`;
  - `TransferParams.segments: number | null` (default null; a whole number 1 to `BOND_SEGMENTS_MAX`);
  - `INVESTMENT_TRANSFER_KINDS` gains `'cash_to_cash' | 'cash_to_isa'`;
  - `transferKind('cash','cash')` → `cash_to_cash`, `transferKind('cash','cash_isa'|'isa')` → `cash_to_isa`;
  - `transferOwnersOk('cash_to_cash', …)` requires the same shares, and `cash_to_isa` uses the Bed and ISA rule;
  - `bondTransferKind(method)` → `'bond_surrender' | 'bond_assign' | null`.

- [ ] **Step 1: Failing tests:**
  - the kinds above;
  - `ScenarioEventSaveSchema` accepts `segments: 50` and refuses `0` and `1.5`;
  - the defaults include `segments: null`.
- [ ] **Step 2: Run** `npx vitest run tests/cashflowCashBondTransfers.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement the schema and the kinds.** Update the FAT-173 and FAT-174 defaults tests for `segments: null`.
- [ ] **Step 4: Migration.** Recreate `check_transfer_rules`:
  - **cash:** cash (non-ISA) to cash (non-ISA) with the same owners and shares; cash (non-ISA) to a cash ISA or ISA whose single owner owns the account.
  - **bonds** (`asset_type` onshore_bond/offshore_bond):
    - a bond to a bond needs `method` `surrender` or `assign_to_spouse`, and `amount = 'all'`;
    - `surrender` needs the same owners and shares;
    - `assign_to_spouse` needs the source owned by one client and the target owned by one other client. The target must be the event's scenario's plan, with no `bond_premiums`, and the only transfer into it.
  - Raise:
    - `scenario_events_transfer_kind` for any other pairing;
    - `scenario_events_transfer_owners` for owners that don't fit;
    - `scenario_events_transfer_assign` for an assignment that doesn't fit.
  - Widen `scenario_events_transfer_method` to the four values, and add `scenario_events_transfer_segments`.
- [ ] **Step 5: SQL tests.** Each allowed pairing passes; each refusal raises its constraint. `supabase db push --remote --dry-run`, then `--yes`; `supabase db query --remote --yes -f supabase/tests/cash_and_bond_transfers.sql`. Expected: "cash and bond transfers tests: ALL PASSED", and `pension_transfers.sql` and `investment_transfers.sql` still pass.
- [ ] **Step 6:** `pnpm db:types`; run the vitest file (PASS); commit "FAT-175: which cash accounts and bonds can transfer (data)".

### Task 2: Cash transfers in a year

**Files:** Modify `packages/core/src/cashflow/transfers/investmentTransfers.ts`; Test `tests/cashflowCashBondTransfers.test.ts`.

**Interfaces:**
- Consumes: Task 1's kinds.
- Produces: `investmentTransfersForYear` handles `cash_to_cash` (a straight move, no gain, no allowance) and `cash_to_isa`:
  - the amount, or `'all'` = the rest of the allowance, capped at the allowance with the FAT-174 warning;
  - enough is moved to pay the charges; there's no gain;
  - `isaUsed` is added to, and a joint account is re-shared in `owners`.

- [ ] **Step 1: Failing tests:**
  - cash to cash moves £5,000;
  - cash into an ISA of £15,000 with a 1% fee from the transfer moves £15,151.52, subscribes £15,000 and leaves the allowance at £5,000;
  - `'all'` fills the allowance;
  - from a joint account, only the holder's share moves and the shares change;
  - the money balances.
- [ ] **Step 2: Run** the file. Expected: FAIL.
- [ ] **Step 3: Implement.** `cash_to_isa` shares Bed and ISA's target and `grossFor` code, with no gains.
- [ ] **Step 4: Run** the file (PASS), plus `tests/cashflowInvestmentTransfers.test.ts` (PASS). Add a projection test: cash into an ISA in 2026, where the account's interest is on what's left and the ISA allowance note counts it. Commit "FAT-175: cash transfers".

### Task 3: Bond transfers in a year (pure)

**Files:** Create `packages/core/src/cashflow/transfers/bondTransfers.ts` (exported from `index.ts`); Test `tests/cashflowCashBondTransfers.test.ts`.

**Interfaces:**
- Produces:
  - `bondTransfersForYear(year, events: InvestmentTransferFacts[], bonds: BondTransferPlan[]) → BondTransfersYear`;
  - `BondTransferPlan {id, assetId, label, owners, value, segments}` (opening value, segments held);
  - `BondTransferYear {eventId, direction, kind: 'bond_surrender'|'bond_assign', otherAssetId, otherLabel, gross, exitCharge, adviserFee, feeFrom, arrives, segments, monthsOutOfMarket}`;
  - `BondTransfersYear {surrenders: Map<sourceId, {gross, exitCharge, fee: TransferFee}>, premiums: Map<targetId, {amount, segments, months}[]>, assignments: Map<sourceId, targetId>, entries, fees: TransferFee[], warnings}`.
- The rules:
  - **A surrender:** gross = the opening value, using `transferCosts`; arrives = gross − exit charge − fee from the transfer; segments = `params.segments ?? held`.
  - **An assignment:** gross = arrives = value; no exit charge; a fee from the transfer is moved to cash, with a warning.
  - A bond already surrendered or assigned that year isn't moved again, with a warning.

- [ ] **Step 1: Failing tests:**
  - a surrender of £100,000 with a 1% exit charge and a £1,000 fee from the transfer: arrives £98,000, the exit charge £1,000, segments as held;
  - `segments: 20` is used;
  - an assignment moves the value, with no costs;
  - an assignment's fee from the transfer is paid from cash, with the warning;
  - a second transfer from the same bond isn't used, with a warning;
  - the money balances.
- [ ] **Step 2: Run** the file. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the file (PASS). Commit "FAT-175: a year's bond transfers".

### Task 4: Bond transfers in the projection

**Files:**
- Modify: `packages/core/src/cashflow/projection/project.ts` (BondState and the bond loop), `packages/core/src/cashflow/investments/bonds.ts` (a premium paid in the projection), `packages/core/src/cashflow/projection/types.ts` (`BondAssetDetail.transfers?: BondTransferYear[]`, `assignedFrom?`).
- Test: `tests/cashflowCashBondTransfers.test.ts`.

**Interfaces:**
- Consumes: Task 3.
- Produces:
  - `addPremium(state, premium, s) → state` in `bonds.ts`: the premium joins the premiums, the segments and the premiums held; its allowance builds up in full from its policy year, whatever share of the older segments is held. A bond with no premiums starts with it.
  - In `project.ts`, a scenario bond with no premiums is in `bonds`, dormant until a premium arrives.

- [ ] **Step 1: Failing projection tests:**
  - **onshore surrender:** £100,000 into a new bond in 2027, premiums £60,000. The surrender is a chargeable event with a £40,000 gain taxed on the owner (FAT-95). The new bond starts on 6 April 2027 with a £100,000 premium and £5,000 of allowance that year. The old bond ends.
  - **a top-up surrender** into an existing bond that's cashed in half its segments: the new premium's allowance counts in full.
  - **an exit charge and fee from the transfer:** the gain is on the value less the exit charge; `transferCharges` and `adviserFees` balance.
  - **an assignment** from Ann to Bob in 2027: no chargeable event; Bob's bond has the value, the premiums, withdrawals to date and allowance; a later surrender's gain is Bob's; the warning about the life assured shows.
  - **the Review Focus cases:** 1, 3 and 4.
  - the surrendered bond's withdrawals that year aren't taken, with the warning.
  - `checkInvariants` is clean in every case.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement:**
  - Run the bond pre-pass before the bond loop, then run the bond loop over the year's sources first.
  - **A surrender:** take the exit charge off the value, then use `bondYear` with an `'all'` withdrawal whose proceeds go to the target, less the fee from the transfer, not to the cash reserve. Add `transfersOut` and audit lines.
  - **The receiver:** `addPremium` before its `bondYear`; its `transfersIn` is the premium.
  - **An assignment:** move the value, allowance, segments and premiums to the target's state, and end the source with `transfersOut` = value.
  - Fees from cash go into `feesFromCash`; the household's `transferCharges` and `adviserFees` include the bond ones.
- [ ] **Step 4: Run** the file and the full suite (PASS). Commit "FAT-175: bond transfers in the projection".

### Task 5: Screens

**Files:**
- Modify: `src/app/cashflow/transfers.ts`, `src/app/cashflow/components/PlanTransfers.tsx`, `src/app/cashflow/workspace/AssetsPanel.tsx`, `src/app/cashflow/components/YearDrillDown.tsx`.
- Test: `tests/cashflowCashBondTransfersUi.test.tsx`.

**Interfaces:**
- Produces:
  - `cashTransferTargets` (folded into `investmentTransferTargets`);
  - `bondTransferTargets(source, bonds, people, scenarioName) → TransferTarget[]` with `method` per target: same-owner bonds give `surrender`; the other client's new empty bonds give `assign_to_spouse`, labelled "{name} (assign to {spouse})".
  - `PlanTransfers` gains:
    - for bonds, no *Transfer* choice (always everything);
    - a *Segments bought* field for a surrender;
    - for an assignment, no exit charge, months or fee source (fee from cash).
  - `transferSummary`: "Surrender everything to move to {bond} in 2027/28 · …", "Assign {bond} to Bob in 2027/28", "Move £5,000 to {account} …", "Pay £15,000 into {ISA} …".

- [ ] **Step 1: Failing UI tests:**
  - under an ordinary cash account, the targets list and saving;
  - under a bond, the targets and methods; the surrender saves `method: 'surrender', segments: null`; the assignment saves `'assign_to_spouse'`;
  - the drill-down rows: "Surrendered to move to {bond}" with the gain note, "Premium from {bond}", "Assigned to Bob’s {bond}" and "Assigned from Ann’s {bond}".
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the UI tests, plus the FAT-173 and FAT-174 UI tests and the full suite (PASS). Commit "FAT-175: cash and bond transfers on screen".

### Task 6: Docs and checks

- [ ] `docs/cashflow/data-model.md` "As built (FAT-175)" in section 4.6; `docs/cashflow/ui.md` "Cash and bond transfers (FAT-175)".
- [ ] `tests/live/cashflowLiveQueries.test.ts`: `scenarioEvents.save (a bond surrender transfer, FAT-175)`.
- [ ] Run `npx tsc -p tsconfig.cashflow.json`, `npx vitest run --maxWorkers=4`, `pnpm db:test`, `pnpm test:live` and `pnpm build`. Expected: all pass. Commit "FAT-175: cash and bond transfers docs" with `dist`.
- [ ] Add a Jira comment on FAT-175; do the self-review and collect the rulings; delete the workspace; stop for the adviser.
