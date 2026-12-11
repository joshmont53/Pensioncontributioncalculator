# Investment Transfers (FAT-174) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The FAT-173 `transfer` event also moves money between investments, and between a cash ISA and an ISA. The supported moves are ISA to ISA, Lifetime ISA to Lifetime ISA or ISA, GIA to GIA (in specie or in cash) and GIA to ISA (Bed and ISA), each with the right tax treatment. Bed and ISA is the first use of the ISA allowance.

**Architecture:**
- **Pure module:** `transfers/investmentTransfers.ts` decides the kind of each move (`transferKind`) and works out a year's investment transfers before the cash account and investment loops (`investmentTransfersForYear`). It uses the "sources first, then receivers" order and `transferCosts` from FAT-173.
- **`project.ts`:**
  - applies the flows to each investment's value and base cost, and to each cash ISA's balance, before interest, sales and growth;
  - adds each gain to the owner's capital gains (taxed by FAT-91);
  - pays the part of a Bed and ISA over the allowance into the owner's cash reserve.
- **Database:** the FAT-173 trigger is extended to the same pairs and owner rules.
- **Screens:** the FAT-173 form is made generic and shown under investments and cash ISAs.

**Tech Stack:** TypeScript, Zod, Postgres (Supabase), React, vitest.

**Spec:** `docs/superpowers/specs/2026-12-10-transfers-design.md`, section 3 (and section 2 for the event and costs).

## Global Constraints

- **Supported moves:**
  - **ISA to ISA** keeps the wrapper and doesn't use the allowance. A cash ISA (a cash account with `isCashIsa`) and a stocks and shares ISA can move either way.
  - **Lifetime ISA:**
    - to another Lifetime ISA: free;
    - to an ISA before `lisa.chargeFreeAge`: the Lifetime ISA withdrawal charge applies, as for a withdrawal (FAT-97), with a warning.
  - **GIA to GIA** (`method`):
    - `'in_specie'`: not a disposal; the base cost moves in proportion;
    - `'cash'`: a sale with CGT (FAT-91), and the proceeds after costs go in.
  - **GIA to ISA (Bed and ISA):** a sale from the GIA with CGT, then a subscription to the ISA.
    - The subscription is capped at what's left of that person's ISA allowance: `isa.annualLimit`, less that year's Lifetime ISA payments and Bed and ISA subscriptions.
    - Anything over the cap goes into the client's cash reserve, with a warning.
    - For a joint GIA, only the ISA owner's share is sold, with a note.
- **Ownership:** a GIA to GIA transfer needs the same owners; ISAs have one owner.
- **Not covered:**
  - VCT, EIS and SEIS can't be transferred.
  - Plain cash to cash is FAT-175, and so are bonds.
- **No rate or limit is hard-coded:** the ISA allowance, the Lifetime ISA charge and age, and the CGT figures come from the settings. Literals carry `// not-config: why`.
- **Money must not appear or vanish:** `invariants.ts` `transfers-balance` must hold in every year.
- **Death:** a transfer whose plan has an owner who isn't a living client that year isn't used, with a warning.
- **Costs:** an exit charge, an adviser fee (from the transfer or from cash) and months out of the market apply to every transfer, as in FAT-173.
- **Contributions:** `redirectContributions` and `blockTransfer` are pension-only. They're saved `true`/`false` as defaults for other plans, and ignored there.

## Review Focus

1. **A Bed and ISA larger than the allowance left, in a year with Lifetime ISA payments.** Only the allowance left is subscribed; the rest goes to the cash reserve with a warning. Test: Task 2.
2. **A Bed and ISA from a joint GIA for more than the ISA owner's share.** It's capped at their share, the other owner's value is untouched, and the shares are re-worked. Test: Task 2.
3. **Two Bed and ISAs in one year into two ISAs of one person.** The second gets only what the first left of the allowance. Test: Task 2.
4. **A Lifetime ISA moved to an ISA in the year the holder reaches the charge-free age.** No charge, as for a withdrawal at that age. Test: Task 3.
5. **Deleting a receiving investment or cash ISA.** Its transfers go too (database cascade, already there from FAT-173). Test: Task 1 SQL.

---

### Task 1: Which plans can transfer (data)

**Files:**
- Create: `supabase/migrations/20261219000000_investment_transfers.sql`, `supabase/tests/investment_transfers.sql`
- Modify:
  - `packages/core/src/cashflow/schemas/scenarioEvents.ts`
  - `packages/core/src/cashflow/transfers/investmentTransfers.ts` (new, kinds only)
  - `packages/core/src/cashflow/index.ts`
  - `src/app/cashflow/data/database.types.ts` (regenerate)
- Test: `tests/cashflowInvestmentTransfers.test.ts`

**Interfaces:**
- Produces:
  - `TransferParams.method: 'in_specie' | 'cash' | null`. It defaults to null; only GIA to GIA reads it, and there null means in specie.
  - `TransferPlanWrapper = InvestmentWrapper | 'cash_isa' | 'cash'`.
  - `InvestmentTransferKind = 'isa_to_isa' | 'lisa_to_lisa' | 'lisa_to_isa' | 'gia_in_specie' | 'gia_cash' | 'bed_and_isa'`.
  - `transferKind(source: TransferPlanWrapper, target: TransferPlanWrapper, method: TransferParams['method']): InvestmentTransferKind | null`. Null means not allowed.
  - `transferOwnersOk(kind, sourceOwners: {personId: string; share: number}[], targetOwners: same): boolean`:
    - GIA to GIA: the same people with the same shares, within £0.000001;
    - Bed and ISA: the ISA's one owner is one of the GIA's owners;
    - ISA kinds: the same one owner.

- [ ] **Step 1: Write the failing tests** in `tests/cashflowInvestmentTransfers.test.ts`.
  - `transferKind`:
    - `('isa','isa',null)` → `'isa_to_isa'`; `('cash_isa','isa')` and `('isa','cash_isa')` → `'isa_to_isa'`;
    - `('lisa','lisa')` → `'lisa_to_lisa'`; `('lisa','isa')` and `('lisa','cash_isa')` → `'lisa_to_isa'`;
    - `('gia','gia',null)` and `('gia','gia','in_specie')` → `'gia_in_specie'`; `('gia','gia','cash')` → `'gia_cash'`;
    - `('gia','isa')` → `'bed_and_isa'`;
    - null for `('isa','lisa')`, `('isa','gia')`, `('gia','lisa')`, `('cash','cash')`, `('cash','isa')`, `('vct','gia')`, `('gia','eis')` and `('seis','isa')`.
  - `transferOwnersOk`:
    - true for a joint 50/50 GIA to a joint 50/50 GIA;
    - false for one at 60/40;
    - true for Bed and ISA from a joint GIA to Bob's ISA;
    - false to Carol's ISA.
  - The save schema:
    - `params.method` defaults to null;
    - `method: 'swap'` is refused.

- [ ] **Step 2: Run** `npx vitest run tests/cashflowInvestmentTransfers.test.ts`. Expected: FAIL (module missing).

- [ ] **Step 3: Implement** the Interfaces block.
  - Add `method: z.enum(['in_specie','cash']).nullable().default(null)` to `TransferParamsSchema`.
  - Export the module from `index.ts`.

- [ ] **Step 4: Write the migration.** Recreate `check_transfer_rules`, keeping its scenario and block checks.
  - **The kind check:**
    - Both plans DC pensions, the FAT-173 rules as they are; otherwise:
    - Each side's wrapper comes from `investment_details.wrapper`, or `cash_details.is_cash_isa` (`'cash_isa'` or `'cash'`).
    - The pair must be one `transferKind` allows, with GIA to GIA reading `params->>'method'`.
    - The error message for anything else: `scenario_events_transfer_kind: these plans can't be transferred between`.
  - **The owner check:** `asset_ownership` rows compared as in `transferOwnersOk`, raising `scenario_events_transfer_owners`.
  - **The SQL test** (`supabase/tests/investment_transfers.sql`, in the style of `pension_transfers.sql`), ending "investment transfers tests: ALL PASSED". It saves:
    - ISA to ISA;
    - cash ISA to ISA;
    - Lifetime ISA to ISA;
    - GIA to GIA in specie between two joint GIAs with the same shares;
    - Bed and ISA from a joint GIA to Bob's ISA.

    It refuses:
    - ISA to GIA;
    - a VCT to a GIA;
    - a pension to an ISA;
    - Bed and ISA to the ISA of someone who doesn't own the GIA;
    - GIA to GIA with different shares.

    It checks that deleting the receiving ISA deletes the transfer.
  - **Apply it:**
    1. `supabase db push --remote --dry-run`, then `--yes`.
    2. `supabase db query --remote --yes -f supabase/tests/investment_transfers.sql`. Expected: "investment transfers tests: ALL PASSED".
    3. Then `supabase db query --remote --yes -f supabase/tests/pension_transfers.sql`. Expected: still passes.
    4. `pnpm db:types`.

- [ ] **Step 5: Run** the test file and `npx vitest run --maxWorkers=4`. Expected: PASS.

- [ ] **Step 6: Commit** "FAT-174: which plans can transfer (data)".

### Task 2: A year's investment transfers (pure)

**Files:**
- Modify: `packages/core/src/cashflow/transfers/investmentTransfers.ts`
- Test: `tests/cashflowInvestmentTransfers.test.ts`

**Interfaces:**
- Consumes: Task 1, and `transferCosts` and `TransferFee` from `pensionTransfers.ts`.
- Produces:
  - **`InvestmentTransferPlan`:** `{ id; assetId; label; wrapper: TransferPlanWrapper; owners: {personId; share}[]; value: number; cost: number }`. For an ISA or a cash ISA, `cost` is 0.
  - **`InvestmentTransferFacts`:** `{ id; sourceId; targetId; year; sortOrder; params: TransferParams }`.
  - **`InvestmentTransferYear`** (one per plan side): `{ eventId; direction: 'out' | 'in'; kind: InvestmentTransferKind; otherAssetId; otherLabel; gross; arrives; costMoved; exitCharge; adviserFee; feeFrom; lisaCharge; gain; toCash; ownerId: string | null; monthsOutOfMarket }`.
    - `ownerId` is set for Bed and ISA, the person whose share is sold.
  - **`investmentTransfersForYear(year, transfers, plans, ctx)`:**
    - `ctx` is `{ allowanceLeft: Map<string, number>; lisaCharge: (amount: number, personId: string) => number; holderName: (personId: string) => string }`.
    - It returns `{ flows: Map<planId, { outValue; outCost; inValue; inCost; outOfMarket }>; owners: Map<planId, {personId; share}[]>; entries: Map<planId, InvestmentTransferYear[]>; gains: Map<personId, CapitalGainYear[]>; toCash: Map<personId, number>; isaUsed: Map<personId, number>; fees: TransferFee[]; lisaCharges: number; warnings: string[] }`.
    - `owners` holds only plans whose shares changed.
    - `ctx.allowanceLeft` is changed in place: each subscription uses it up.

**The rules**, per transfer of this year in `sortOrder`, departures from opening value less earlier departures, then arrivals:
- **`gross`:**
  - the amount, or `'all'` = what's left;
  - for Bed and ISA, capped at the ISA owner's share of what's left;
  - less than asked gives the FAT-173 "asks for … only … is left" warning.
- **Cost:**
  - `costMoved = cost × gross ÷ value` (TCGA 1992 s42 pooling);
  - `transferCosts(gross, params)` gives the exit charge, the fee and what arrives.
- **`isa_to_isa`, `lisa_to_lisa`:** `inValue = arrives`, `inCost = 0`.
- **`lisa_to_isa`:**
  - `lisaCharge = ctx.lisaCharge(gross, owner)`, taken from what arrives;
  - a warning: `"{name}’s transfer from {src} to {tgt} in {yyyy/yy} pays the Lifetime ISA withdrawal charge of £X."`
- **`gia_in_specie`:** `inCost = costMoved`; no gain. *Ruling to ledger:* charges and fees reduce the value that arrives, not the cost.
- **`gia_cash`:**
  - a gain per owner by share: `proceeds = gross × share`, `cost = (costMoved + exitCharge) × share`, `gain = proceeds − cost`;
  - the exit charge is an incidental cost of disposal (TCGA 1992 s38(1)(c)); the adviser fee isn't;
  - `inCost = arrives`.
- **`bed_and_isa`:**
  - The gain is all the ISA owner's: `proceeds = gross`, `cost = costMoved + exitCharge`.
  - The subscription is `min(arrives, allowanceLeft)`; `toCash` is the rest.
  - The warning when `toCash > 0`: `"{name}’s Bed and ISA from {src} to {tgt} in {yyyy/yy} subscribes £S, what’s left of the ISA allowance; the other £C goes to the cash reserve."`
  - **A joint GIA:** the new shares are each owner's value after the sale ÷ the value left, and they go in `owners`.
- **Every kind:**
  - `outOfMarket = inValue × months ÷ 12`;
  - fees as in FAT-173 (`TransferFee`), with the fee shared by owner share for a joint GIA;
  - the `CapitalGainYear.saleId` is the transfer's id.

- [ ] **Step 1: Write the failing tests.** Plans are built with a helper `plan(id, wrapper, value, cost, owners?)`, with Ann as the owner by default.
  - **`'moves ISA to ISA without using the allowance'`:** £10,000 from a £30,000 ISA. Expect:
    - out 10,000 and in 10,000;
    - `isaUsed` empty;
    - no gains.
  - **`'a cash ISA moves into an ISA'`:** the `cash_isa` plan's outValue is 5,000.
  - **`'moves a GIA in specie with its base cost in proportion'`:** £20,000 from a GIA worth £50,000 with a £30,000 cost, a 1% fee from the transfer. Expect:
    - outCost 12,000 and inCost 12,000;
    - inValue 19,800;
    - no gains.
  - **`'sells for a GIA to GIA in cash, the exit charge a cost of the sale'`:** the same, with a £200 exit charge. Expect:
    - a gain of 20,000 − 12,000 − 200 = 7,800;
    - inValue 19,800;
    - inCost 19,800.
  - **`'Bed and ISA sells, taxes the gain and subscribes up to the allowance'`:** £25,000 from a GIA worth £50,000 with a £30,000 cost, `allowanceLeft` 20,000. Expect:
    - a gain of 25,000 − 15,000 = 10,000 for Ann;
    - ISA inValue 20,000;
    - toCash Ann 5,000;
    - isaUsed Ann 20,000;
    - `allowanceLeft` now 0;
    - the warning, exactly: "Ann Smith’s Bed and ISA from gia to isa in 2026/27 subscribes £20,000.00, what’s left of the ISA allowance; the other £5,000.00 goes to the cash reserve."
  - **`'two Bed and ISAs share the allowance'`:** £15,000 then £15,000 into two ISAs with `allowanceLeft` 20,000. Expect the subscriptions 15,000 and 5,000, and toCash 10,000.
  - **`'a joint GIA sells only the ISA owner’s share'`:** a £100,000 GIA at 50/50 with Bob, `'all'` to Ann's ISA. Expect:
    - gross 50,000;
    - owners now `[{ann, 0}, {bob, 1}]`;
    - the gain is all Ann's.
  - **`'a joint GIA: an amount over the owner’s share is capped'`:** £60,000 asked. Expect gross 50,000 and the "only … is left" warning.
  - **`'a Lifetime ISA to an ISA pays the charge'`:** `ctx.lisaCharge` returns 25% of the amount. £8,000 moved: arrives 6,000, lisaCharge 2,000, and the warning.
  - **`'a Lifetime ISA to a Lifetime ISA is free'`:** lisaCharge 0.
  - **`'money out of the market'`:** 3 months on £20,000 in → outOfMarket 5,000.
  - **`'money in balances money out'`:** for a mixed year, Σ outValue = Σ inValue + Σ toCash + exit charges + fees from transfers + lisaCharges.

- [ ] **Step 2: Run** the file. Expected: the new tests FAIL.

- [ ] **Step 3: Implement** `investmentTransfersForYear` in the module.

- [ ] **Step 4: Run** the file. Expected: PASS.

- [ ] **Step 5: Commit** "FAT-174: a year's investment transfers".

### Task 3: In the projection

**Files:**
- Modify:
  - `packages/core/src/cashflow/projection/project.ts`
  - `packages/core/src/cashflow/investments/gia.ts` (`investmentYear` gains `outOfMarket = 0`: income and growth are on `invested − min(outOfMarket, invested)`)
  - `packages/core/src/cashflow/projection/types.ts`
  - `packages/core/src/cashflow/config/usage.ts` (`isa.annualLimit` usedBy `'Bed and ISA (FAT-174)'`)
- Test: `tests/cashflowInvestmentTransfers.test.ts` (through `project`, as in `tests/cashflowTransfers.test.ts`)

**Interfaces:**
- Consumes: Tasks 1–2.
- Produces:
  - `InvestmentAssetDetail.transfers?: InvestmentTransferYear[]` and `CashAccountAssetDetail.transfers?: InvestmentTransferYear[]`;
  - a note line `${year}:note:${personId}:isa-allowance` labelled "ISA allowance", in any year with a Bed and ISA;
  - `PersonYear.isaSubscriptions?: number`.

- [ ] **Step 1: Write the failing tests** through `project`, with `checkInvariants` on every run.
  - **`'a Bed and ISA in 2026'`:** Ann has a £30,000 salary; a GIA of £50,000 with a £30,000 cost at 0% growth; a new ISA. £20,000 is moved. Expect:
    - gia closing 30,000 and baseCost 18,000;
    - isa closing 20,000;
    - Ann's capital gains of 8,000 and CGT 900;
    - the ISA allowance note "£20,000.00 of the £20,000.00 ISA allowance used: £20,000.00 by Bed and ISA."
  - **`'Lifetime ISA payments use the allowance first'`:** Ann pays £4,000 a year into a LISA and moves £20,000. Expect:
    - a subscription of £16,000;
    - £4,000 to the cash reserve;
    - the warning.
  - **`'a cash ISA to an ISA'`:** the cash ISA's interest is on what's left after the transfer, and its card's `transfers` has the out entry.
  - **`'a Lifetime ISA at the charge-free age moves free'`:** Ann born 1966-04-06, a 2026 transfer: no charge. Born 1980: the charge, in `household.transferCharges`.
  - **`'an adviser fee from cash on a joint GIA is shared'`:** the fee is split by share, in each owner's `adviserFeesFromCash`.
  - **`'an owner who has died'`:** a transfer in a year after Ann's death isn't used, with the warning "A transfer from gia in {year} isn’t used: not every owner is a living client that year."
  - **`'VCT, EIS and SEIS can’t be transferred'`:** a saved VCT transfer isn't used, with the warning "A transfer from {name} isn’t used: these plans can’t be transferred between."

- [ ] **Step 2: Run.** Expected: FAIL.

- [ ] **Step 3: Implement.**
  - Read transfer events whose plans are investments or cash accounts into `InvestmentTransferFacts`, refusing (with a warning) a pair `transferKind` rejects or owners `transferOwnersOk` rejects. DC transfers stay as they are.
  - Move the Lifetime ISA payments (`lisaYears`) above the cash account loop.
  - Before that loop:
    - work out each living client's `allowanceLeft` = `cfg` `isa.annualLimit` − Lifetime ISA payments;
    - call `investmentTransfersForYear` over the plans whose owners are all living clients.
  - Apply the flows to `acct.balance` before interest, and to the investment's `{value, cost}` and `owners` before `investmentYear`, with `outOfMarket`.
  - Merge `gains` into `capitalGains`, `toCash` into `saleProceeds`, and fees into the FAT-173 fee maps.
  - Add the LISA charges and the exit charges into `household.transferCharges`.
  - Count `gross` in the source's `transfersOut` and `arrives` in the target's `transfersIn`.
  - Add the ISA allowance note, and for a joint GIA's Bed and ISA a note "Only {name}’s share of {gia} is sold: the ISA is theirs alone."

- [ ] **Step 4: Run** the file and `npx vitest run --maxWorkers=4`. Expected: PASS, invariants included.

- [ ] **Step 5: Commit** "FAT-174: investment transfers in the projection".

### Task 4: Golden case

**Files:**
- Modify: `tests/cashflow/golden/calculators.ts` (a transfer choice's `from` and `to` may name investments or cash accounts)
- Create: `tests/cashflow/golden/projection-084.json`

- [ ] **Step 1: Write golden 084, "A Bed and ISA with a gain over the annual exempt amount".** Phase "3k", `signedOff: null`.
  - **Input:**
    - Ann, born 1975-04-06, with a £30,000 salary;
    - a GIA of £50,000 with a £30,000 base cost, at 0% growth and no yield or charge;
    - an ISA of nil, `scenarioPlan`;
    - £20,000 moved in 2026.
  - **Expected:**
    - `gia.closing 30000` and `gia.baseCost 18000`;
    - `isa.closing 20000`;
    - `ann.capitalGains 8000` and `ann.capitalGainsTax 900`.
  - **Workings:**
    - the cost is £30,000 × 20,000 ÷ 50,000 = £12,000, so the gain is £8,000;
    - less the £3,000 annual exempt amount, £5,000 is taxable;
    - Ann's taxable income is £17,430, which leaves £20,270 of the basic rate band, so the whole £5,000 is at 18%: £900;
    - the subscription of £20,000 uses the whole allowance.

- [ ] **Step 2: Run** `npx vitest run tests/cashflowGolden.test.ts`. Expected: FAIL.

- [ ] **Step 3: Extend the calculator.**

- [ ] **Step 4: Run.** Expected: PASS. Never change the expected figures to match.

- [ ] **Step 5: Commit** "FAT-174: Bed and ISA golden case".

### Task 5: Screens

**Files:**
- Create: `src/app/cashflow/components/PlanTransfers.tsx`, which is the FAT-173 `DcTransfers` made generic. `DcTransfers` becomes a thin wrapper, and its tests must stay green.
- Modify:
  - `src/app/cashflow/transfers.ts`
  - `src/app/cashflow/workspace/AssetsPanel.tsx`
  - `src/app/cashflow/components/YearDrillDown.tsx`
- Test: `tests/cashflowInvestmentTransfersUi.test.tsx`

**Interfaces:**
- **`investmentTransferTargets(source, investments, cashAccounts)`:** returns `{ id; label; newInScenario: boolean; kind: InvestmentTransferKind }[]`, the plans `transferKind` and `transferOwnersOk` allow.
- **`transferSummary`:** adds "· in specie" or "· in cash" for GIA to GIA, and starts "Bed and ISA" for a GIA to ISA ("Bed and ISA £20,000 to Vanguard ISA in 2026/27").
- **`PlanTransfers` props:** `{ scenario; source: { id; name; personId: string | null }; targets: { id; label; newInScenario; kind?: InvestmentTransferKind }[]; pension?: { blockOffered: (targetId: string, all: boolean) => boolean }; caseStartTaxYear; holders; transfers; onSave; onDelete }`.
  - *Contributions follow the money* and *Block transfer* show only with `pension`.
  - *Method* ("In specie" / "In cash") shows only when the chosen target's kind is a GIA to GIA.

- [ ] **Step 1: Write the failing UI tests.**
  - **Under a GIA in a scenario:**
    - "Transfers from {GIA} in {scenario}" offers the owner's ISAs and the GIAs with the same owners, but not a Lifetime ISA, a VCT or another person's ISA;
    - choosing a GIA shows *Method*;
    - saving a Bed and ISA calls `scenarioEvents.save(null, { eventType: 'transfer', assetId: gia.id, targetAssetId: isa.id, … params: expect.objectContaining({ amount: 20000, method: null }) })`.
  - **Under a cash ISA:** *Add transfer* is there and offers the owner's ISA.
  - **Under a VCT:** no transfer group.
  - **The drill-down:**
    - the GIA's card has "Transferred out to {ISA}" −£20,000 with the note "Bed and ISA: £8,000 gain";
    - the ISA's card has "Transferred in from {GIA}" +£20,000.
  - **The DC transfer tests** in `tests/cashflowTransfersUi.test.tsx` still pass.

- [ ] **Step 2: Run** the file. Expected: FAIL.

- [ ] **Step 3: Implement.**

- [ ] **Step 4: Run** it, the DC UI tests and the whole suite. Expected: PASS.

- [ ] **Step 5: Commit** "FAT-174: investment transfers on screen".

### Task 6: Docs and checks

- [ ] **Docs:**
  - `docs/cashflow/data-model.md`: "As built (FAT-174)" in section 4.6, covering the kinds, owner rules, method, CGT and the ISA allowance;
  - `docs/cashflow/ui.md`: "Investment transfers (FAT-174)".
- [ ] **Live checks:** `tests/live/cashflowLiveQueries.test.ts` gains `scenarioEvents.save (a Bed and ISA transfer, FAT-174)`.
- [ ] **Run:**
  - `npx tsc -p tsconfig.cashflow.json`
  - `npx vitest run --maxWorkers=4`
  - `pnpm db:test`
  - `pnpm test:live`
  - `pnpm build`

  Expected: all pass. Commit "FAT-174: investment transfers docs" with `dist`.
- [ ] **Wrap-up:**
  - a Jira comment on FAT-174;
  - the self-review and the ledger rulings;
  - then stop for the user, who tests the screens and reviews golden 084.
