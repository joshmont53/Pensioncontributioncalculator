# Transfer checklist (FAT-176)

This lists every kind of transfer the modeller makes (Phase 3k, FAT-168), how the projection treats it and the tests that prove it. Phase 3k closes when the adviser signs off every row and the golden cases.

All transfers are one `transfer` scenario event, from a plan to a plan in a tax year (`params`: amount, exit charge, adviser fee and where it's paid from, months out of the market, method, segments). Design: `docs/superpowers/specs/2026-12-10-transfers-design.md`. "Golden" means a hand-worked case in `tests/cashflow/golden/`. SQL tests are in `supabase/tests/`.

## Each kind

| Kind | From → to | Treatment in the projection | Rules | Tests |
|---|---|---|---|---|
| Pension to pension | DC pot → DC pot of the same person, existing or new (FAT-173) | A recognised transfer, not a payment (FA 2004 s169). Moved on 6 April before growth, the uncrystallised and crystallised parts in proportion. The exit charge and an adviser fee taken from it reduce what arrives. Withdrawal plans stop after a full transfer, and contributions can follow the money. A guaranteed annuity rate is lost | The same holder. An inherited pot isn't transferred | `cashflowTransfers.test.ts` ("moving money", "what a transfer stops and loses"); golden `projection-082` (three pots consolidated, with exit charge and fees, against the base); SQL `pension_transfers.sql` |
| Lost protections | DC pot with protected tax-free cash or pension age → any pot | An ordinary transfer loses them, and the new plan gives the standard 25% (FA 2004 Sch 36 paras 31–34) | – | `cashflowTransfers.test.ts` ("protected tax-free cash and a protected pension age are lost…"); golden `projection-083` |
| Block transfer | DC pot → a new plan in the scenario, everything | Keeps protected tax-free cash and pension age (para 22), if it's the only money transferred into the plan. Otherwise it's an ordinary transfer, with a warning | Everything; a new plan only | `cashflowTransfers.test.ts` ("a block transfer…", three tests); SQL `pension_transfers.sql` |
| ISA to ISA | ISA or cash ISA → ISA or cash ISA (FAT-174) | Keeps the wrapper; doesn't use the ISA allowance | The same one holder | `cashflowInvestmentTransfers.test.ts` ("moves ISA to ISA…", "a cash ISA moves into an ISA", "a cash ISA to an ISA"); SQL `investment_transfers.sql` |
| Lifetime ISA to Lifetime ISA | LISA → LISA | Free | The same holder | `cashflowInvestmentTransfers.test.ts` ("a Lifetime ISA to a Lifetime ISA is free") |
| Lifetime ISA to ISA | LISA → ISA or cash ISA | The 25% withdrawal charge before age 60, with a warning | The same holder | `cashflowInvestmentTransfers.test.ts` ("a Lifetime ISA to an ISA pays the charge", "…at the charge-free age moves free…") |
| GIA re-registration | GIA → GIA, in specie | No disposal: the base cost moves in proportion (TCGA 1992 s42) | The same owners and shares | `cashflowInvestmentTransfers.test.ts` ("moves a GIA in specie…") |
| GIA in cash | GIA → GIA, `method: cash` | A sale with CGT. The exit charge is a cost of the sale; the adviser fee isn't. The new GIA's base cost is what arrives | The same owners and shares | `cashflowInvestmentTransfers.test.ts` ("sells for a GIA to GIA in cash…") |
| Bed and ISA | GIA → ISA | The amount is what goes into the ISA ("the rest of the ISA allowance" fills it). Enough is sold on 6 April to pay it and its charges. At the end of the year the GIA sells more to pay the CGT it causes; the cash reserve pays any shortfall, with a warning. From a joint GIA, only the ISA holder's share is sold | The ISA holder owns the GIA | `cashflowInvestmentTransfers.test.ts` (the "Bed and ISA…" tests, both describes); golden `projection-084`; SQL `investment_transfers.sql` |
| Cash to cash | Ordinary account → ordinary account (FAT-175) | A straight move; interest on what's left | The same owners and shares | `cashflowCashBondTransfers.test.ts` ("moves cash to cash"); SQL `cash_and_bond_transfers.sql` |
| Cash into an ISA | Ordinary account → ISA or cash ISA | A subscription with no sale: the amount is what goes in ("the rest of the ISA allowance" fills it). From a joint account, only the ISA holder's share moves, and the account is re-shared | The ISA holder owns the account | `cashflowCashBondTransfers.test.ts` ("pays cash into an ISA…", "a joint account paying into one owner's ISA is re-shared") |
| Bond surrender | Bond → bond with the same owners, existing or new | A full surrender on 6 April, a chargeable event, with the exit charge off the value (ITTOIA 2005 s484). That year's withdrawals aren't taken, with a warning. What arrives is a new premium with its own 5% allowance and segments (as held, unless set) | Always the whole bond; one move per bond a year | `cashflowCashBondTransfers.test.ts` ("a surrender…", "an exit charge and a fee from the transfer…", "…withdrawals that year aren't taken", "a surrender in the year the owner dies…"); golden `projection-085`; SQL `cash_and_bond_transfers.sql` |
| Assignment to a spouse | One client's bond → the other client's new bond with no premiums | Not for money, so not a chargeable event (s514). The premiums, segments, allowance and withdrawals to date go with it. The adviser fee is paid from cash. The spouse is taken as the life assured, with a warning | Always the whole bond; sole owners who differ, both clients | `cashflowCashBondTransfers.test.ts` ("an assignment to Bob…", "an assignment in the year the assignor dies…") |
| Bed and SIPP | GIA → the holder's DC pot (FAT-177) | The amount is the net contribution ("the most that gets tax relief": the relief limit left, net of basic rate). Enough is sold on 6 April, and the proceeds go to the cash reserve. A one-off relief at source contribution follows: the provider's top-up, the relief limit, and the band extension, which lowers the CGT on the sale. At the end of the year the GIA sells more for the CGT, as for Bed and ISA | The pot's holder owns the GIA | `cashflowBedAndSipp.test.ts` (all); golden `projection-086`; SQL `bed_and_sipp.sql` |
| Plans a scenario creates | Any new pot, ISA, GIA, cash account or bond in a scenario (FAT-172) | Starts at nil, gets money only by transfer or contribution, and isn't in the base. A premium-less bond is dormant until a premium arrives | – | `cashflowScenarioPlans.test.ts`, `cashflowScenarioPlansUi.test.tsx`; SQL `scenario_plans.sql` |

## The general rules

- **Timing**: every transfer happens on 6 April, before withdrawals and growth. In a tax year, sources move first, then receivers, in the events' order. A chain moves only the middle plan's opening value (`cashflowTransfers.test.ts`, "a chain in one year…").
- **Charges**: an exit charge and an adviser fee are a rate or an amount. The fee can come from the transfer or from cash. They're never more than what leaves (`cashflowTransfers.test.ts`, "transfer costs"). The `transfers-balance` invariant checks that what goes in, plus the charges and fees taken, equals what goes out, every year.
- **Months out of the market**: the money moved earns no growth or interest for that many months.
- **Death**: a plan held by someone who isn't a living client that year isn't moved, with a warning. Everything a death causes goes in the year of death.
- **On screen**: the *Transfers in {scenario}* group under each plan lists only the moves allowed. The year drill-down shows each move on both plans (`cashflowTransfersUi.test.tsx`, `cashflowInvestmentTransfersUi.test.tsx`, `cashflowCashBondTransfersUi.test.tsx`, `cashflowBedAndSippUi.test.tsx`).

## Not covered yet

- **Annual allowance and MPAA checks** on contributions, Bed and SIPP's included (Phase 4).
- **Employer contributions and carry-forward** for Bed and SIPP.
- **The age-75 limit on relief at source.**
- **Transfers out of a VCT, EIS or SEIS holding.** They can't be transferred.
- **Overseas transfers (QROPS)** and **DB to DC transfers.**
