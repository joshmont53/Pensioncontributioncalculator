# Bed and SIPP Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** FAT-177 (3k-6): a transfer from a GIA to a DC pension, "Bed and SIPP". Enough of the GIA is sold to make a net relief at source contribution of the amount the adviser states, and to pay the capital gains tax the sale causes.

**Architecture:** A new investment transfer kind, `bed_and_sipp`, on the existing `transfer` event. It works like Bed and ISA:
- On 6 April the holder's share of the GIA is sold, worked back from the net amount plus the charges taken from the transfer. The proceeds go to the cash reserve.
- The projection adds a one-off relief at source contribution of that net amount, into the pot, for that person and year. `pensionContributionsYear` then does the rest as for any relief at source contribution: the basic rate top-up, the relief limit and its warning, band extension, the pot at the end of the year, and the client paying from the cash reserve.
- At the end of the year, the GIA sells more to pay the CGT the sale causes. This is the Bed and ISA tax sale, generalised to both kinds.

**Tech Stack:** TypeScript, zod, vitest, React, Supabase (Postgres) migrations.

**Spec:** Jira FAT-177. The transfers design is `docs/superpowers/specs/2026-12-10-transfers-design.md`. The Bed and ISA net-amount rule is in the FAT-174 follow-up (commit 7d88c4b).

## Calls for the adviser (to approve before Task 1)

1. **"Everything" means the most that gets tax relief.**
   - *Transfer* offers *The most that gets tax relief* (`amount: 'all'`) or *An amount* (the net contribution).
   - "The most" is the relief limit left, net of basic rate. The relief limit is the higher of relevant UK earnings and £3,600 gross (`pensions.reliefBasicAmount`), less the person's other net pay and relief at source contributions that year.
   - It's not capped at the annual allowance. Annual allowance and MPAA checks come in Phase 4 for every contribution (`pensions.annualAllowance` is planned there), and a Bed and SIPP contribution is an ordinary relief at source contribution, so those checks will cover it.
   - An amount over the relief limit still goes in, with the existing "goes in with no basic rate top-up" warning.
2. **Into any of the holder's DC pots,** existing or new in the scenario. The GIA must be owned by the pot's holder, alone or jointly; from a joint GIA only the holder's share is sold, as for Bed and ISA.
3. **The cash shows both sides.** The sale proceeds go to the cash reserve on 6 April, and the contribution is paid from it, as other personal contributions are. If the GIA can't cover the amount, what there is is sold and contributed, with a warning.
4. **Out of scope:** employer contributions, carry-forward, and the age-75 limit on relief. The engine doesn't check age 75 for any contribution today.

## Global Constraints

- Nothing hard-coded. Every literal number needs `// not-config: why` or `// not-config(not a tax figure): why`. Rates come from settings: `incomeTax.basicRate` and `pensions.reliefBasicAmount`.
- Everything caused by a death goes in the year of death. A GIA held by someone who isn't a living client that year isn't sold, with the existing warning.
- Commit trailer: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Don't push.
- No golden cases (FAT-176).

## Review Focus

1. A Bed and SIPP and a Bed and ISA from the same GIA in the same year. The year-end tax sale should cover both, sharing the tax by gain, and the GIA should never go below zero.
2. The relief at source band extension from the contribution should lower the CGT rate on the sale's own gain. The year-end tax sale reads `cgt.basicRateBandLeft` after the extension.
3. `'all'` with no relevant earnings should give £3,600 gross, so £2,880 net at a 20% basic rate.
4. A GIA smaller than the amount: everything is sold and that is contributed, with a warning. The CGT shortfall is paid from the cash reserve, with a warning.
5. A Bed and SIPP contribution must not appear as a recurring contribution in later years. It's one-off, `startTaxYear = endTaxYear = year`.

---

### Task 1: The data

**Files:**
- Create: `supabase/migrations/20261221000000_bed_and_sipp.sql`, `supabase/tests/bed_and_sipp.sql`
- Modify: `packages/core/src/cashflow/transfers/investmentTransfers.ts` (kinds, `TransferPlanWrapper`, `transferKind`, `transferOwnersOk`)
- Test: `tests/cashflowBedAndSipp.test.ts`

**Interfaces:**
- Produces:
  - `TransferPlanWrapper` gains `'pension'`.
  - `INVESTMENT_TRANSFER_KINDS` gains `'bed_and_sipp'`.
  - `transferKind('gia', 'pension', null) === 'bed_and_sipp'`. Any other source into `'pension'` gives null.
  - `transferOwnersOk('bed_and_sipp', source, target)` uses the Bed and ISA rule: the target has one owner, who owns the source.

- [ ] **Step 1: Write the failing tests.**
  - `transferKind('gia','pension',null)` is `'bed_and_sipp'`.
  - `transferKind('isa','pension',null)` and `transferKind('cash','pension',null)` are null.
  - `transferOwnersOk('bed_and_sipp', [{a,0.5},{b,0.5}], [{a,1}])` is true; with target `[{c,1}]` it's false.
- [ ] **Step 2: Run** `npx vitest run tests/cashflowBedAndSipp.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** The migration recreates `check_transfer_rules`:
  - A GIA source (`investment_details.wrapper = 'gia'`) with a DC pension target (`dc_pension_details`) gives kind `bed_and_sipp`. `method` must be null, `segments` null, and `blockTransfer` and `redirectContributions` false.
  - Owners (`scenario_events_transfer_owners`): the pot's person owns the GIA.
  - The DC to DC branch still applies only when both ends are DC pots.
  - SQL tests:
    - GIA to a DC pot is accepted.
    - ISA to a DC pot is refused (`scenario_events_transfer_kind`).
    - GIA owned by someone else to the pot is refused (owners).
  - Apply with `supabase db push --remote --dry-run`, then `--yes`.
- [ ] **Step 4: Run** the vitest file, then `supabase db query --remote --yes -f supabase/tests/bed_and_sipp.sql`, then the investment and pension transfer SQL tests. Expected: all PASS.
- [ ] **Step 5: Commit** "FAT-177: Bed and SIPP (data)".

### Task 2: A year's Bed and SIPP (pure)

**Files:**
- Modify: `packages/core/src/cashflow/transfers/investmentTransfers.ts`
- Test: `tests/cashflowBedAndSipp.test.ts`

**Interfaces:**
- Consumes: Task 1's kind.
- Produces:
  - `investmentTransfersForYear(year, transfers, plans, ctx)`. `ctx` gains `pensionRoom: Map<personId, number>`: the net contribution `'all'` can make. It is used up as Bed and SIPPs are made.
  - The result gains `pensionContributions: Map<personId, { eventId: string; potId: string; net: number; fromLabel: string }[]>`.
  - A pot target is an `InvestmentTransferPlan` with wrapper `'pension'`, value 0 and owners `[{holder, 1}]`. It gets no `flows` entry and no `in` entry.
  - The source's `out` entry has kind `'bed_and_sipp'`, with `gain`, `gross` and `arrives` (the net contribution).
  - `flows` for the source has `outValue = gross`.

- [ ] **Step 1: Write the failing tests** (no exit charge, base cost half the value):
  - £8,000 from a £100,000 GIA: gross 8,000, net 8,000, gain 4,000, and `pensionContributions` has `{net: 8000, potId}`.
  - With a 1% exit charge from the transfer: gross is about 8,080.81, and net is 8,000.
  - `'all'` with `pensionRoom` 2,880: net 2,880.
  - A joint GIA (50/50, £10,000) asked for £8,000: £5,000 is sold, net is £5,000, and there's a warning containing "left to sell".
  - Two Bed and SIPPs with `'all'` share the room: the second gets what's left.
- [ ] **Step 2: Run** the file. Expected: FAIL.
- [ ] **Step 3: Implement.** Extend the `subscription` path: `subscription` covers `bed_and_isa`, `cash_to_isa` and `bed_and_sipp`. For `bed_and_sipp`:
  - the room is `ctx.pensionRoom` instead of `allowanceLeft`;
  - there's no `isaUsed`;
  - the arrival is recorded in `pensionContributions` instead of `flows`;
  - the warning word is "Bed and SIPP".
- [ ] **Step 4: Run** the file and `tests/cashflowInvestmentTransfers.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** "FAT-177: a year's Bed and SIPP".

### Task 3: In the projection

**Files:**
- Modify: `packages/core/src/cashflow/projection/project.ts`
- Test: `tests/cashflowBedAndSipp.test.ts`

**Interfaces:**
- Consumes: Task 2's `pensionRoom` and `pensionContributions`.
- Produces:
  - Each person's tax for the year takes `extraContributions: ContributionFacts[]`. Each is a one-off relief at source contribution: id `bed-and-sipp:{eventId}`, `assetId` the pot's asset id, `employeeBasis 'amount'`, `employeeValue` net, `employeeAmountIsNet true`, `frequency 'one_off'`, `startTaxYear = endTaxYear = year`, `escalationType 'none'`.
  - The contributions into pots at the end of the year include them.
  - The year-end tax sale handles entries of kind `bed_and_isa` or `bed_and_sipp`. The label is "Bed and SIPP" in its warning and explanation.

- [ ] **Step 1: Write the failing tests** (`project`, one client earning £60,000, a £100,000 GIA with base cost £50,000 and 0% growth, a SIPP new in the scenario):
  - £8,000 in 2026/27:
    - the SIPP gets £10,000 in that year (8,000 + 2,000 top-up);
    - the GIA's transfers out are £8,000 plus the tax sale;
    - an audit line `…:bed-and-isa-tax:{event}` labels the sale "Sold for the capital gains tax";
    - the person's relief at source gross is £10,000;
    - `invariants` pass.
  - `'all'` with no earnings (a retired client): the contribution is £2,880 net and £3,600 gross.
  - The band extension: the same £8,000 for a client on £55,000 has CGT on the gain at the basic rate wherever the extended band covers it. The tax due is less than with the same sale as a plain GIA sale.
  - The next year has no contribution from it.
  - A GIA of £3,000 asked for £8,000: £3,000 is contributed, with a warning.
- [ ] **Step 2: Run** the file. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - The pre-pass adds DC pots of living clients to `movablePlans` as `'pension'` targets.
  - Parse GIA to DC transfers into `investmentTransferFacts`. The pension transfer parsing must skip them.
  - `pensionRoom` per living client is the relief limit left, net of basic rate. Work it out from `pensionContributionsYear` on their own contributions and pay for the year, before the transfers: `(reliefLimit − netPayRelief − reliefAtSourceGross) × (1 − basicRate)`, and never below 0.
  - The proceeds go to the cash reserve as sale proceeds, as Bed and ISA's do.
  - Add a note line `…:bed-and-sipp:{event}`: "Bed and SIPP: £X of {GIA} sold to pay £Y net into {pot}, which the provider grosses up to £Z."
- [ ] **Step 4: Run** the file, `tests/cashflowInvestmentTransfers.test.ts`, `tests/cashflowTransfers.test.ts` and the golden tests. Expected: PASS, and goldens unchanged.
- [ ] **Step 5: Commit** "FAT-177: Bed and SIPP in the projection".

### Task 4: Screens

**Files:**
- Modify:
  - `src/app/cashflow/transfers.ts` (`investmentTransferTargets` gains the person's DC pots; `transferSummary`)
  - `src/app/cashflow/components/PlanTransfers.tsx`
  - `src/app/cashflow/workspace/AssetsPanel.tsx` (pass `dcPensions`; `summaryPlans` include pots)
  - `src/app/cashflow/components/YearDrillDown.tsx`
- Test: `tests/cashflowBedAndSippUi.test.tsx`

**Interfaces:**
- Consumes: Task 1's `transferKind`.
- Produces: `investmentTransferTargets(source, investments, cashAccounts, scenarioName, pensions?: readonly DcPension[])`. Each pot's label is `{provider} (Bed and SIPP)`, or `{provider} (new in {scenario}, Bed and SIPP)`, and its kind is `'bed_and_sipp'`.

- [ ] **Step 1: Write the failing tests.**
  - Under a GIA, *To* lists the holder's SIPP.
  - *Transfer* offers "The most that gets tax relief" and "An amount".
  - Saving sends `{amount: 8000, method: null}` with `targetAssetId` the pot.
  - The summary is "Bed and SIPP £8,000 net into Aviva SIPP in 2026/27", or "Bed and SIPP the most that gets tax relief into …".
  - In the drill-down, the GIA card has "Bed and SIPP into Aviva SIPP" with the gain note, and the pot's contribution row reads "Bed and SIPP from {GIA}".
- [ ] **Step 2: Run** it. Expected: FAIL.
- [ ] **Step 3: Implement.** The amount hint: "The net contribution: the provider adds basic rate tax. Enough is sold to pay for it and its charges, and at the end of the year, the capital gains tax it causes."
- [ ] **Step 4: Run** it with the other transfer UI tests and the full suite. Expected: PASS.
- [ ] **Step 5: Commit** "FAT-177: Bed and SIPP on screen".

### Task 5: Docs and checks

- [ ] Add "As built (FAT-177)" to section 4.6 of `docs/cashflow/data-model.md`, and add "Bed and SIPP (FAT-177)" to `docs/cashflow/ui.md`.
- [ ] Add the live check `scenarioEvents.save (a Bed and SIPP transfer, FAT-177)`.
- [ ] Run `npx tsc -p tsconfig.cashflow.json`, `npx vitest run --maxWorkers=4`, `pnpm db:test`, `pnpm test:live` and `pnpm build`. Expected: all pass. Commit "FAT-177: Bed and SIPP docs" with `dist`.
- [ ] Add a Jira comment on FAT-177, do the self-review, delete the workspace, and stop for the adviser.
