# FAT-168: transfers and consolidation (Phase 3k)

## Intent

An adviser often recommends moving money between plans: consolidating old pensions into one cheaper plan, moving a GIA into an ISA a year at a time (Bed and ISA), or moving a cash ISA to a stocks and shares ISA. The modeller should show what that recommendation does. A transfer is a **scenario decision**, so a scenario with the transfer can be put next to one without it and the difference seen: lower charges, the cost of the advice and any exit charge, any tax, and any protection lost.

Phase 3 is about the features existing and being right. The screens should work and be clear, but they don't need polish: a tidy-up story will follow.

## Goals

- A **transfer** event in a scenario. It moves everything, or a set amount, from one plan to an existing plan or a plan the scenario creates, in a tax year.
- **Consolidation:** several transfers into one receiving plan.
- **Costs on each transfer:**
  - an optional exit charge (% or £);
  - an optional **initial adviser fee** (% or £), by default taken from the money transferred, or paid from the client's cash;
  - optional months out of the market (none by default).
- **The right tax treatment for each kind of plan** (below).
- **Plans a scenario creates:** a DC pension, ISA, GIA, cash account or bond. Listed under Assets for that scenario only. Withdrawal plans and contributions can point at them like any other plan.
- **Golden cases, signed off by the adviser:**
  - three DC pots consolidated into a new plan with lower charges, against the base;
  - a Bed and ISA with a gain over the annual exempt amount;
  - a pension transfer that loses protected tax-free cash, with the warning shown.

## Non-goals

- **DB to DC transfers** (CETV and the advice requirement over £30,000): a story of their own if wanted.
- **VCT, EIS and SEIS:** they can't be transferred. Their shares are sold, and FAT-98 covers sales.
- **Ongoing adviser fees.** A new plan's annual charge can include them for now.
- **Bonds assigned into trust** (Phase 8b).
- **Polished screens** (a later tidy-up story).

## Anti-goals

- **Money must not appear or vanish.** In the year of a transfer, what leaves a plan arrives in the other, less the exit charge and any fee taken from it.
- **No rate or limit is hard-coded.** The ISA allowance, the standard tax-free cash share and the CGT figures come from the settings. Fees and charges are what the adviser enters.
- **A transfer that loses something valuable is never silent.** Lost protected tax-free cash, a protected pension age, a guaranteed annuity rate, or a Lifetime ISA charge each gets a warning.

## Approaches considered

- **A. A new plan is a real plan that belongs to the scenario** (`assets.scenario_id`). It's listed under Assets for that scenario only, and withdrawal plans and contributions can point at it. **Chosen by the adviser**, because "consolidate, then draw down from the new plan" needs withdrawal plans on the new plan.
- **B. The new plan lives only inside the transfer**, and the old pots' withdrawal plans and contributions carry over automatically. Simpler, but awkward when three pots each have their own withdrawal plan. Not chosen.

## Design

### 1. Plans a scenario creates (subtask 1)

- **Storage:** `assets.scenario_id uuid null`, referencing the scenario, deleted with it. Null means a case fact, the same in every scenario.
- **Loading:** the facts for a scenario include the case's plans and that scenario's own plans, never another scenario's.
- **Copying:** `duplicate_scenario` copies the scenario's own plans (new ids), and the events, contributions and withdrawal plans that point at them are re-pointed at the copies. `clone_case` does the same for every scenario.
- **Adding one:** under Assets, in the open scenario, with the usual forms (DC pension, investment, cash account, bond). The plan starts at nil value on the scenario's first day, and its value comes from transfers. Its row has a "New in {scenario}" badge.
- **Contributions** can point at a scenario's own pension. They're saved with that scenario: a contribution to a scenario plan belongs to the scenario.

### 2. The transfer event, and pension to pension (subtask 2)

**The event**
- New event type `transfer`, `triggerKind 'tax_year'`. It has two new columns, `asset_id` (the source plan) and `target_asset_id` (the receiving plan), both referencing `assets` and deleted with them.
- Params:
  - `amount`: `'all'` or a sum;
  - `exitCharge`: rate or £, optional;
  - `adviserFee`: rate or £, optional;
  - `feeFrom`: `'transfer'` (default) or `'cash'`;
  - `monthsOutOfMarket`: 0 to 12, default 0;
  - `redirectContributions`: default true when the amount is `'all'`;
  - `method`: per kind, below.
- A rate is a share of what leaves the plan.

**In the engine**
- Transfers happen at the start of the tax year, before growth, after that year's opening value.
- The source's `transfersOut` is what leaves. The receiver's `transfersIn` is that amount less the exit charge and, when `feeFrom` is `'transfer'`, less the fee.
- The exit charge and a fee taken from the transfer are new household figures, `transferCharges` and `adviserFees`. The transfers invariant becomes: transfers out = transfers in + transferCharges + adviserFees from transfers.
- A fee paid from cash is an outgoing from the client's cash reserve, and appears in the drill-down Summary as "Adviser fees".
- **Months out of the market:** the money moved earns no growth for those months that year. That's `(12 − n)/12` of the year's growth on it.
- **After a full transfer** the source is nil and closes.
  - Its withdrawal plans stop from that year, with a note.
  - If `redirectContributions` is set, contributions to the source go to the receiver from that year. Otherwise they keep going to the source (which reopens it).

**Pension to pension**
- No tax.
- The crystallised and uncrystallised parts move separately. A part-transfer takes from each in proportion.
- **Protections lost**, each with a warning naming the plan:
  - **Protected tax-free cash** (the pot's `tfcRate` above the standard share in the settings): lost unless the transfer is a **block transfer**. A block transfer is a new tick box, allowed only into a new plan with no other sources; that plan keeps the rate.
  - **A protected pension age:** lost unless a block transfer, as above.
  - **A guaranteed annuity rate:** a new tick box on the pot, `hasGuaranteedAnnuityRate`. Always lost.
- An inherited pot (from a death) can't be transferred in this phase: a warning, and the transfer isn't used.

**Screens**
- A transfer form under the source plan in the open scenario.
- In the drill-down, rows on both plans, "Transferred out to {plan}" and "Transferred in from {plan}", plus the exit charge and fee.

### 3. Investments (subtask 3)

- **ISA to ISA:** keeps the wrapper and doesn't use the allowance. A cash ISA (a cash account with `isCashIsa`) and a stocks and shares ISA can move either way.
- **Lifetime ISA:**
  - to another Lifetime ISA: free;
  - to an ISA before 60: the Lifetime ISA withdrawal charge applies, as for a withdrawal (FAT-97), with a warning.
- **GIA to GIA** (`method`):
  - `'in_specie'`: not a disposal; the base cost moves in proportion;
  - `'cash'`: a sale with CGT (FAT-91), and the proceeds after costs go in.
- **GIA to ISA (Bed and ISA):** a sale from the GIA with CGT, then a subscription to the ISA.
  - The subscription is capped at what's left of that person's **ISA allowance** (`isa.annualLimit`, less that year's ISA subscriptions and Lifetime ISA payments). This is the first time the allowance is tracked.
  - Anything over the cap goes into the client's cash reserve, with a warning.
  - For a joint GIA, only the ISA owner's share is sold, with a note.
- Ownership: a GIA to GIA transfer needs the same owners; ISAs have one owner.

### 4. Cash and bonds (subtask 4)

- **Cash to cash:** a straight move between accounts with the same owners. A cash ISA keeps its wrapper.
- **Bond to bond** (`method`):
  - `'surrender'`: moving provider. A full surrender, which is a chargeable event (FAT-94, taxed by FAT-95); the proceeds are the receiving bond's premium.
  - `'assign_to_spouse'`: not for money, so not a chargeable event (ITTOIA 2005 s514). The receiving bond is owned by the spouse, and the premiums, withdrawals to date and allowance history go with it.

### 5. Checklist and sign-off (subtask 5)

- A transfer checklist (each kind of transfer, its treatment and the tests).
- The three golden cases above, plus one with an exit charge and a fee.
- Data model and ui docs.
- Adviser sign-off.

## What's left to the builder

- Column names, the exact copy of warnings and notes, and how the forms lay out. Keep them consistent with the existing sale and withdrawal forms.
- *My call:* a scenario can create plans in the base scenario too, as it can have sales there.
- *My call:* the model has no plain ISA subscriptions yet (only Lifetime ISA payments and VCT, EIS and SEIS subscriptions), so the ISA allowance counts Lifetime ISA payments and Bed and ISA subscriptions until Phase 4 adds the others.
- The order of transfers within a year when several touch one plan. Sources first, then receivers, in the events' sort order.

## Jira

FAT-168's subtasks, one per section above: FAT-172 (plans a scenario creates), FAT-173 (the transfer event, pension to pension, charges and fees), FAT-174 (investments), FAT-175 (cash and bonds), FAT-176 (checklist and sign-off). Each one stops for the adviser's review before the next starts.
