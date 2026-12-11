# Transfers Checklist, Golden Cases and Phase 3k Sign-off Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** FAT-176 (3k-5). Write the transfer checklist and the golden cases, ready for the adviser's sign-off of FAT-168, which closes Phase 3.

**Architecture:** No engine changes. The golden runner (`tests/cashflow/golden/calculators.ts`, `projection.year`) learns three things:
- a bond new in the scenario;
- a bond as a transfer plan;
- `compareBase`, which also runs the case with no scenario choices and outputs `base.<key>` for every key.

Two new golden cases are added and 082 gains its base figures. Each case's figures come from a hand calculation in its workings, never from the engine.

**Tech Stack:** TypeScript, zod, vitest; JSON golden cases.

**Spec:** `docs/superpowers/specs/2026-12-10-transfers-design.md` section 5; Jira FAT-176.

## Calls for the adviser (to approve before Task 1)

1. **The four goldens FAT-176 names are three that exist plus one change:**
   - 082 (three pots consolidated, with a 2% exit charge and 1% adviser fees) also covers "one case with an exit charge and an adviser fee". It gains **its base figures**: the three old pots left where they are, £103,425 + £62,244 + £41,580 = £207,249 at the end of 2026/27, against £205,606.80 consolidated. In year one, the fees and charges outweigh the lower charge.
   - 083 is the lost protected tax-free cash case.
   - 084 is Bed and ISA with a gain over the annual exempt amount.
2. **Two new goldens, for what FAT-175 and FAT-177 left to this ticket:**
   - **085, a bond surrender to a new bond:**
     - The old bond is £120,000 from a £100,000 premium in 2016 (100 segments), with a 1% exit charge and a £500 adviser fee from cash.
     - The chargeable event gain is £118,800 − £100,000 = £18,800.
     - The new bond's premium is £118,800, with a 5% allowance of £5,940.
     - There's no growth. Ann has no other income, so the gain is within her allowances and the basic-rate credit, and there's no tax.
   - **086, a Bed and SIPP of £8,000 net:**
     - Ann earns £60,000, and the GIA is £100,000 with a £50,000 base cost.
     - The pension gets £10,000, and the band extension leaves £270 of the basic rate band.
     - The GIA sells X more for the CGT: X = (18% × £270 + 24% × £730) ÷ 0.88 = £254.32.
   - Cash to cash, cash into an ISA and assignment to a spouse get no golden: they're moves with no tax, already covered by unit tests.
3. **Sign-off** is yours: you sign off goldens 082 to 086 and the checklist. Then I mark FAT-168's subtasks and FAT-168 done in Jira, which closes Phase 3k.

## Global Constraints

- Golden figures are hand-calculated in `workings`, with legislation in `source`; `signedOff: null` until the adviser signs.
- Nothing hard-coded in the runner without `// not-config: why`.
- Commit trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Don't push.

## Review Focus

1. `compareBase` must run the same facts with `isBase: true` and no events. A plan new in the scenario then isn't in the base, so its `base.` keys are 0.
2. A bond new in the scenario with no premiums must be allowed only with `scenarioPlan: true`. Existing bonds still need at least one premium.
3. 085's tax must be 0 for the reason the workings give. If the engine gives anything else, stop and find out why; don't change the expected figure.

---

### Task 1: The golden runner

**Files:**
- Modify: `tests/cashflow/golden/calculators.ts`
- Test: `tests/cashflowGolden*.test.ts` (whatever runs the golden files)

**Interfaces:**
- Produces:
  - Bond input gains `scenarioPlan: boolean` (default false). `premiums` may be empty only when it's true.
  - Transfer choices may name bonds.
  - Outputs gain `<bond>.transfersIn` and `<bond>.transfersOut`.
  - Top-level input gains `compareBase: boolean` (default false). When true, every output key is repeated as `base.<key>` from the base run.

- [ ] **Step 1:** Change 082's expected figures to include `base.a.closing` 103425, `base.b.closing` 62244, `base.c.closing` 41580 and `base.new.closing` 0, with `compareBase: true`. Run the golden test. Expected: FAIL (unknown input key, or missing outputs).
- [ ] **Step 2:** Implement the runner changes.
- [ ] **Step 3:** Run the golden tests. Expected: PASS, with the other 90 cases unchanged.
- [ ] **Step 4:** Commit "FAT-176: golden runner: bonds in transfers, against the base".

### Task 2: Goldens 085 and 086

**Files:**
- Create: `tests/cashflow/golden/projection-085.json`, `tests/cashflow/golden/projection-086.json`

- [ ] **Step 1: Write both from hand calculations** (the figures in call 2):
  - **085 expects:**
    - `old.gain` 18800, `old.closing` 0, `old.transfersOut` 120000;
    - `new.transfersIn` 118800, `new.closing` 118800, `new.allowanceAvailable` 5940;
    - `household.transferCharges` 1200, `household.adviserFeesFromCash` 500, `household.tax` 0.
  - **086 expects:**
    - `sipp.contributions` 10000;
    - `gia.closing` 91745.68;
    - `ann.capitalGainsTax` 254.32;
    - `household.transferCharges` 0.
- [ ] **Step 2: Run the golden tests.** Expected: PASS. If a figure differs, find out which side is wrong, the hand calculation or the engine, and ledger a ruling. Never copy the engine's figure in.
- [ ] **Step 3:** Commit "FAT-176: golden cases 085 and 086".

### Task 3: The checklist and docs

**Files:**
- Create: `docs/cashflow/transfer-checklist.md`, in the style of `docs/cashflow/inflow-checklist.md`
- Modify: `docs/cashflow/data-model.md` (section 4.6: the goldens), `docs/cashflow/ui.md` (only if anything is missing)

- [ ] **Step 1:** Write the checklist. Give one row per kind: DC to DC, block transfer, ISA to ISA, Lifetime ISA to Lifetime ISA, Lifetime ISA to ISA, GIA in specie, GIA in cash, Bed and ISA, cash to cash, cash into an ISA, bond surrender, assignment to a spouse, Bed and SIPP. For each, give:
  - its treatment (tax, charges, timing);
  - its rules (owners, amount);
  - its tests: unit test file and test name, golden id, and SQL test.

  Then list the general rules (6 April timing, sources then receivers, months out of the market, the death year, one bond move a year) and what's out of scope.
- [ ] **Step 2:** Run `npx tsc -p tsconfig.cashflow.json`, `npx vitest run --maxWorkers=4`, `pnpm db:test`, `pnpm test:live` and `pnpm build`. Expected: all pass.
- [ ] **Step 3:** Commit "FAT-176: transfer checklist" with `dist`. Add a Jira comment on FAT-176, then stop for the adviser's sign-off.
