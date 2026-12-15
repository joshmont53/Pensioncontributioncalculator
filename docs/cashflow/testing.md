# Cash flow modeller: how calculations are tested

Every calculation phase closes only when all four layers pass, and the adviser has signed off that phase's golden fixtures.

| Layer | Where | What it proves |
|---|---|---|
| Unit tests | `tests/cashflow*.test.ts` | Each rule at every edge (£1 below, at and above each threshold) |
| Golden fixtures | `tests/cashflow/golden/*.json` | Whole worked examples match an independent hand or HMRC calculation to the penny |
| Invariants | `checkInvariants()` in `@calc/core/cashflow` | Every projection reconciles and conserves money, whatever the inputs |
| Property tests | `fast-check` in `tests/cashflowInvariants.test.ts` and later engine tests | The invariants hold across thousands of random households |

## Money
The engine calculates at full precision and rounds only for display. Two amounts are equal if they round to the same penny (`moneyEqual`, `roundPence` in `money.ts`).

## Golden fixtures
One JSON file per worked example, named `<id>.json`:

```json
{
  "id": "income-tax-001",
  "title": "£60,000 employment income, 2026/27, rUK, income tax only",
  "phase": "0",
  "calculator": "incomeTax.computeTax",
  "taxYear": 2026,
  "input": { "nonDividendIncome": 60000 },
  "expected": { "personalAllowance": 12570, "totalTax": 11432 },
  "workings": ["step-by-step hand calculation"],
  "source": "where the method and figures come from",
  "signedOff": null
}
```

- `calculator` names an adapter in `tests/cashflow/golden/calculators.ts` (input object in, named £ lines out).
  - `projection.year` (Phase 2 on) runs the whole engine, `project()`, on a case built from the input with the shipped settings, and reports the fixture's tax year. Lines are per person, `<key>.grossIncome`, `.tradingAllowance`, `.personalAllowance`, `.taxableIncome`, `.basicRateTax`, `.higherRateTax`, `.additionalRateTax`, `.incomeTax`, `.class1`, `.class1AnnualMaximumReduction`, `.class4`, `.class4AnnualMaximumReduction`, `.nationalInsurance`, `.totalTax`, `.netIncome` and `.cashReserve`, and for the household, `household.externalIncome`, `.tax`, `.netIncome` and `.cashReserves`. People need a date of birth for a fixture after the first projected year.
    - Pensions (Phase 3): per person also `.statePension`, `.dbPension`, `.taxFreeCash` (DB), `.annuity`, `.dcTaxFreeCash`, `.dcPension` (taxable DC withdrawals), `.lumpSumAllowanceUsed` (tax-free cash the Lump Sum Allowance covered that year) and `.mpaaTriggered` (1 from the year the MPAA is triggered). Each DC pot in `dcPensions` (its `id`, lower-case letters, names it) reports `<id>.opening`, `.withdrawals`, `.taxFreeCash`, `.taxable`, `.crystallisedInYear`, `.growth`, `.charges`, `.crystallised`, `.uncrystallised` and `.closing`. People can carry `lsaUsed`, `lsdbaUsed`, `mpaaTriggeredOn` and `smallPotsTaken`; `scenarioChoices` take DC withdrawal plans as `{ type: 'dc_drawdown' | 'dc_ufpls' | 'dc_tfc_only' | 'dc_small_pot', dcPension, age, params }`, with `params` as the plan type's schema.
    - Savings (Phase 3c): per person also `.savingsInterest` (taxable), `.cashIsaInterest`, `.savingsPersonalAllowance` (the allowance set against savings), `.startingRateAvailable`, `.startingRateAmount`, `.personalSavingsAllowance` (the allowance that applies), `.personalSavingsAllowanceUsed`, `.savingsBasicRateTax`, `.savingsHigherRateTax`, `.savingsAdditionalRateTax` and `.savingsTax`; `.incomeTax` stays the tax on non-savings income only. Each account in `cashAccounts` (`{ id, owners: [{ person, share }], balance, interestRate (null: the cash interest setting), isCashIsa, accountType, valueAsAt }`) reports `<id>.opening`, `.interest` and `.closing`.
    - Dividends (Phase 3d): incomes of type `company_dividend`; per person also `.dividends`, `.dividendPersonalAllowance` (the allowance set against dividends, which ITA 2007 s25 can make more than what's left after other income), `.dividendAllowanceUsed`, `.dividendOrdinaryRateTax`, `.dividendUpperRateTax`, `.dividendAdditionalRateTax` and `.dividendTax`. `.totalTax` includes it; `.incomeTax` and `.savingsTax` don't.
    - Property (Phase 3e): `properties` (`{ id, use, value, valueAsAt, growthRate, jointTenancy, owners: [{ person, share }] }`) and `mortgages` (`{ id, property, balance, interestRate, repaymentType (default interest_only), termEnd, borrowers: [{ person, share }] }`, FAT-102: the interest on them is a let property's finance costs; interest only pays balance × rate a year), and incomes of type `rental` with `property` (the property's `id`), `voidMonths`, `expenses` (£ a year) and `rentARoom`; people can carry `section24FinanceCostsBf`. Per person also `.rentalProfit` (their share of rent less voids and expenses, before reliefs; finance costs on a dwelling aren't deducted), `.propertyAllowance` and `.rentARoomRelief` (the profit each relief took away), `.propertyIncome` (taxable, after reliefs and losses), `.propertyPersonalAllowance`, `.propertyBasicRateTax`, `.propertyHigherRateTax`, `.propertyAdditionalRateTax`, `.propertyTax` (before Section 24), `.financeCosts`, `.section24BroughtForward`, `.section24Relieved`, `.section24Reduction` (given, after capping at the tax due) and `.section24CarriedForward`. `.totalTax` includes property tax less the reduction.
    - Contributions (Phase 3f): `contributions` (`{ person, method, pot, employment, charity, basis, value, net, employerBasis, employerValue, frequency }`): `pot` names a DC pot (none for Gift Aid), `employment` the income a salary sacrifice or net pay contribution goes through (give that income an `id`), `value` is £ per `frequency` or a fraction of salary with `basis: "percent"`, and a relief at source or Gift Aid amount is what the client pays (`net: true`). Per person also `.adjustedNetIncome`, `.basicRateBandExtension`, `.salarySacrificed`, `.salarySacrificeIncomeTaxSaved`, `.salarySacrificeNiSaved`, `.netPayContributions`, `.netPayIncomeTaxSaved`, `.reliefAtSourcePaid`, `.reliefAtSourceTopUp`, `.reliefAtSourceGross`, `.reliefAtSourceHigherRateRelief` (claimed through self-assessment, any allowance restored included), `.giftAidPaid`, `.giftAidGross`, `.giftAidClaimedByCharity`, `.giftAidHigherRateRelief` and `.giftAidCharge`; each pot `<id>.contributions`; the household `household.outgoings`. `tests/cashflowGoldenCrossCheck.test.ts` checks these cases against the existing Pension Contribution Calculator and explains where it differs.
    - Capital gains (Phase 3h): `investments` (`{ id, value, valueAsAt, baseCost, growthRate, annualCharge, yieldRate, incomeTreatment, owners: [{ person, share }] }`); properties can carry `purchasePrice`, `purchaseDate`, `purchaseCosts`, `capitalImprovements` and `residencePeriods` (`[{ fromDate, toDate }]`); people can carry `capitalLossesBf`; `scenarioChoices` take `{ type: 'investment_sale', investment, year, params }` (params as `InvestmentSaleParamsSchema`) and `{ type: 'property_sale', property, year, price, saleCostsRate }`. Per person also `.saleProceeds`, `.capitalGains`, `.capitalLosses` (this year's), `.capitalLossesBroughtForwardUsed`, `.annualExemptAmountUsed`, `.taxableGains`, `.cgtBasicRateBandLeft`, `.cgtBasicRateTax`, `.cgtHigherRateTax`, `.capitalGainsTax` and `.capitalLossesCarriedForward` (in a year with a sale); each investment `<id>.opening`, `.sold`, `.costOfSales`, `.gain`, `.growth`, `.closing` and `.baseCost` (the pool at the end of the year); each property sold that year `<id>.salePrice`, `.saleCosts`, `.netProceeds`, `.baseCost`, `.gainBeforeRelief`, `.prrPercent`, `.privateResidenceRelief` and `.gain`; and `household.capitalGainsTax`. `.totalTax` doesn't include CGT.
    - Investment bonds (Phase 3i): `bonds` (`{ id, wrapper, value, valueAsAt, growthRate, annualCharge, premiums: [{ date, amount, segments }], withdrawalsToDate, gainsTaxed, allowanceAvailable, owners: [{ person, share }] }`); `scenarioChoices` take `{ type: 'bond_withdrawal', bond, year, params }` (params as `BondWithdrawalParamsSchema`). Each bond reports `<id>.opening`, `.withdrawn`, `.allowanceAvailable`, `.excess`, `.gain` (this year's chargeable event gains), `.years` (N for top-slicing), `.growth` and `.closing`. In a year with gains, per person also `.bondGains`, `.bondGainsPersonalAllowance`, `.bondGainsStartingRate`, `.bondGainsPersonalSavingsAllowance`, `.bondGainsBasicRateTax`, `.bondGainsHigherRateTax`, `.bondGainsAdditionalRateTax`, `.bondGainsTaxBeforeRelief`, `.topSlicingTotalLiability`, `.topSlicingAnnualEquivalent`, `.topSlicingSliceTax`, `.topSlicingRelievedLiability`, `.topSlicingRelief`, `.bondDeficiencyRelief`, `.bondTaxTreatedAsPaid`, `.bondTaxTreatedAsPaidUsed`, `.otherIncomeTax`, `.totalIncomeTax` and `.bondGainsTax` (what the gains add; in `.totalTax`).
    - Outgoings and liabilities (Phase 4, FAT-106): people can carry `unusedAa1` to `unusedAa3` (unused annual allowance from the year before to 3 years before); `mortgages` can carry `fixedUntil` with `reversion` (`base`: the base rate setting plus `reversionMargin`; `set`: `reversionRate`); `scenarioChoices` take `{ type: 'account_payment', account, year, params }` (params as `AccountPaymentParamsSchema`). Per person also `.pensionInput`, `.thresholdIncome`, `.aaAdjustedIncome`, `.annualAllowance` (after any taper), `.taperReduction`, `.mpaaExceeded` (1 or 0), `.carryForwardAvailable`, `.carryForwardUsed`, `.annualAllowanceExcess`, `.annualAllowanceUnused`, `.annualAllowanceCharge` (in `.totalTax`), `.annualAllowanceWarning` (1 if the projection's warning names this year), `.isaPayments`, `.accountPaymentsNotPaidIn` and `.isaAllowanceWarning` (likewise); each mortgage `<id>.opening`, `.interest`, `.monthlyPayments`, `.finalPayment`, `.repayments`, `.closing` and `.monthlyPayment` (at the end of the year); each investment `<id>.contributions`; and `household.unfundedShortfall`.
    - Assets and the balance sheet (Phase 5, FAT-112): `outgoings` (`[{ amount, escalation }]`: regular spending from now on, £ a year, `none` or `cpi`), paid from the clients' cash, so what's left of take-home pay is the surplus saved to the cash reserves; `otherAssets` (`{ id, kind, value, valueAsAt, projectValue, growthRate, baseCost, isWasting, owners: [{ person, share }] }`: a business, car, art or other asset, grown at `growthRate` when `projectValue`). Each other asset reports `<id>.opening`, `.growth` and `.closing`; per person `.cashReserveOpening`; and the balance sheet at the end of the year, `household.assets` (everything owned, the cash reserves included), `household.owed` (debts and student loans) and `household.netWorth`. `settings` (`{ "economic.cashReturn": 0 }`) changes a setting for every year, e.g. so the cash reserves earn nothing and a case tests one thing.
  - `bondGains.tax` (Phase 3i) runs the bond gain tax and top-slicing code on its own with the settings in the input (`settings.incomeTax`, `.savings`, `.dividends`), for HMRC's worked examples, which are for 2022/23: `nonSavingsIncome`, `savingsIncome`, `dividendIncome`, `gains: [{ gain, years, onshore }]`, `deficiency`. Lines: `gains`, `taxOnGains`, `totalLiability`, `annualEquivalent`, `sliceTax`, `relievedLiability`, `topSlicingRelief`, `deficiencyRelief`, `taxTreatedAsPaid`, `taxTreatedAsPaidUsed`, `otherIncomeTax`, `totalIncomeTax`.
- `expected` lists the lines to check. Each one is compared to the penny.
- `workings` and `source` must let someone reproduce the figures without the code.
- `signedOff` stays `null` until the adviser approves: `{ "by": "adviser", "date": "YYYY-MM-DD" }`. Unsigned fixtures still run; `pnpm test` lists them.

If a fixture fails, the test prints a per-line diff:

```
income-tax-001: £60,000 employment income, 2026/27, rUK, income tax only
 line                expected         actual           diff
 higherRateTax      £3,892.00      £3,891.20         -£0.80   ✗
 (8 other lines match)
```

## Invariants
`checkInvariants(projection)` returns every violation, with the year, the item and the figures. An empty list means all is well.

- **years-continuous**: one entry per tax year, with no gaps.
- **finite-numbers**: no NaN or infinity anywhere.
- **non-negative**: balances, flows, income and tax are never below zero (growth may be negative).
- **net-equals-gross-minus-tax**: checked for each person, each year.
- **asset-reconciles**: closing = opening + growth − charges + contributions − withdrawals + transfers in − transfers out.
- **asset-continuity**: opening = last year's closing. An asset only disappears at £0, and only appears at £0.
- **liability-reconciles** and **liability-continuity**: the same rules for loans; closing = opening + interest + new borrowing − repayments.
- **transfers-balance**: money moved between assets nets to zero.
- **household-totals**: household tax, contributions, withdrawals and borrowing equal the sum of the items.
- **cash-conserved**: external income + money paid in from outside (employer pension contributions and the relief at source top-up, FAT-82) + asset withdrawals + new borrowing + unfunded shortfall = tax + outgoings + asset contributions.
- **deterministic** (`checkDeterministic(run, input)`): two runs give identical output, and the input is unchanged.

The output contract these rules check is `Projection` in `packages/core/src/cashflow/projection/types.ts`.

`project(caseFacts, scenario, settings)` (`projection/project.ts`, FAT-54) produces it. `tests/cashflowProject.test.ts` runs every projection it builds through `checkInvariants()`, plus 200 random households and a determinism check (`checkDeterministic`). Each year runs in a fixed order: opening → growth → incomes → tax → surplus or shortfall → closing. Each client's surplus goes to their cash reserve (asset id `cash-reserve:<personId>`), which passes to the surviving client in their final year. The reserve earns interest at the cash interest setting (`economic.cashReturn`) on its balance on 6 April; the interest stays in the reserve and is its owner's savings income (FAT-109, `tests/cashflowReserveInterest.test.ts`; golden cases projection-093 and 094). Tests of other things set the cash interest to 0% (`tests/cashflow/noReserveInterest.ts`, or a golden case's `settings` input) so their income is only what they set up. A shortfall comes out of the client's own reserve, then the other living client's (a couple's cash is pooled, FAT-105), and only then is unfunded. Anything the engine can't project yet (rent with no property in the case, a non-client's income) is listed in `projection.warnings`.

## Contributions and allowances (FAT-103)

- `cashflowAnnualAllowance`: the annual allowance on its own: the taper, carry forward from the 3 years before (oldest first), the MPAA and its alternative allowance, and the charge as the top slice at the main rates.
- `cashflowContributionAllowances`: the same in the projection (hand-worked: £70,000 in on £100,000 of pay is £10,000 over, a £4,000 charge), payments into ISAs, general and cash accounts (end of year, the ISA allowance shared in order, surplus only, joint shares, a GIA's base cost) and bond top-ups (6 April, own segments), each run through `checkInvariants`; and the allowance rings built from it.
- `cashflowAccountPaymentsUi`: the forms, the rows, copies per scenario, the side menu count and the drill-down's ISA panel and rings.
- `supabase/tests/contribution_allowances.sql`: the checks and rules in the database, and `clone_case`.

## Protection (FAT-104)

- `cashflowProtection`: premiums on their own (due dates, months in force, ages, annual and indexed premiums) and in the projection: £360 a year with its audit line and the cash reserve, the term end (£330 then nil), the start, income protection to an age, a job ending, deaths (single, joint first and second), a scenario's stop and take-out, and the schema's rules; each run through `checkInvariants`.
- `cashflowProtectionUi`: the rows' words, the Timeline's lanes and gaps, the Cards / Table / Timeline views, adding life cover (with a salary multiple) and income protection, editing with changes in each scenario, critical illness's claims, deleting, and premiums on Spending and in the drill-down's outflows.
- `supabase/tests/protection.sql`: the checks, `save_protection_policy`, the links, and `clone_case` / `duplicate_scenario`.

## Outflow tab and chart (FAT-105)

- `cashflowOutflow`: the rows add up to each year's outgoings; who, category and type; by category; made by the model against the reserves and tax; what's left against the reserves' moves; debt and commitments; a couple's pooled cash; the chart's spending and tax, drawn and shortfall in both bases, its key and table; and the tab's table, cards, blocks, cards beside them and today's money.
- `cashflowOutflowReconcile`: in every golden projection year, the Summary's surplus or shortfall (`yearLeft`) equals the cash reserves' moves; and on the chart, a year with a shortfall reaches the spending and tax line exactly, and no other year falls short of it (`barRow`).
- `cashflowContributionAllowances` (*contributions come after spending and tax*): chosen contributions cut back to what's left, with the note and warning; net pay never cut; a top-up paid from saved cash; a couple's payments from surplus within the household's surplus; no year short while a chosen contribution is paid.

## Other assets and Premium Bonds (FAT-107)

`tests/cashflowOtherAssets.test.ts` works each case by hand: held at value or projected (its own rate, or a business at the setting), a sale on 6 April with its proceeds to cash, the capital gains tax rulings (a car and a wasting asset exempt; art's £6,000 chattels exemption, the 5/3 cap above it and a loss as if sold for £6,000; a missing base cost warned), a share passing on a death, Premium Bonds prizes tax-free, and the drill-down's group and income row. Every projection goes through `checkInvariants()`. `tests/cashflowOtherAssetsUi.test.tsx` adds them on the Add asset page (with a sale on step 3), edits and deletes one on Assets, and checks the form's rules. `supabase/tests/other_assets.sql` checks the tables, rules, save function, sales and clones. The settings probe `otherAsset` covers `economic.businessGrowth` and `cgt.chattelsExemption`. No golden cases yet: the hand-worked figures are in the test file.

## Asset projection on random households (FAT-108)

`tests/cashflowAssetProperties.test.ts` builds 200 seeded random households, each with a random mix of every kind of asset (DC pensions with crystallised parts, cash accounts, cash ISAs and Premium Bonds, investments in every wrapper with their yield paid out or reinvested, bonds, property, a business, car, art or other asset), contributions through each method, spending, and deaths. Each household's scenario also makes random changes: investment sales, subscriptions, payments into accounts, bond withdrawals, property and asset sales, drawdown, UFPLS and tax-free cash plans, and transfers with charges, fees and months out of the market. Every year of every asset must reconcile (`asset-reconciles`: opening + growth − charges + contributions − withdrawals + transfers in − transfers out = closing), and every other invariant must hold. The test also checks that the households cover every kind and change, that projections are deterministic, and that a property or other asset is never sold unless the scenario sells it.

- A failing seed is rerun with `randomHousehold(seed)` (`tests/cashflow/randomHousehold.ts`). Ages at death are at least the person's age at the end of the first year, as the app requires (`minAgeAtDeath`).
- 2,000 households were run once while the test was written. They found three faults, now fixed and pinned:
  - A DC pension's money out of the market could be more than was left in a part after crystallising or drawdown, and turn it negative. It now follows the money and is capped at what's left.
  - A VCT, EIS or SEIS subscription after the projection's last year crashed the projection. It's now ignored, with a warning.
  - A drawdown could pay out negative income (the same out-of-market fault).

## Risk levels (FAT-171)

`tests/cashflowRiskLevels.test.tsx`: the scale's names and keys; a plan checked against its owner and a joint plan against the more cautious owner; an investment growing at its level's setting (7% at 6) unless it has its own rate; a DC pension at level 2 growing 3%, then 1% from a per-year override; the forms' level pills, placeholders and the note above the attitude; the Add asset presets and preview; People's attitude saved for the case; the Assets tag, flag, column and spread; and the drill-down's Risk column. `supabase/tests/risk_levels.sql` covers the columns, their checks, the default, saving through the RPCs, and copying in `duplicate_scenario` and `clone_case`. Golden cases are unchanged: level 4's 5% is the old pension and investment return. The sources of projection-032 to 036 now name `economic.riskReturn4`.

## Drill-down pensions panel (FAT-110)

`tests/cashflowDrillPensions.test.tsx` covers:

- **Engine output**:
  - the pot's withdrawals by kind;
  - tax-free cash to date, with its years;
  - the lump sum and death benefit allowance used, and its cap;
  - the State Pension status (qualifying years, annual amount, start date and age, and nothing for a client with no State Pension);
  - the minimum pension age.
- **The panel**:
  - tiles, allowance bars and the tax-free cash still to come (25%, or a protected share, of the uncrystallised value, capped);
  - the pot card's badges, figures and rows;
  - the State Pension and annual allowance boxes;
  - the DB, annuity and protected tax-free cash panels, and their dashed examples;
  - the closing note.
- **Other sections**: only the types the household has, with no examples; a household with one of each shows the board's panel for its bond (segments and the 5% allowance), ISA and ISA allowance, general account, VCT lot, cash, home and let property, business, car, mortgage, credit card and student loan.

The DC pension, withdrawal, transfer and Bed and SIPP drill-down tests now read the new pot card. The earlier tickets' asset card tests (bonds, cash, investments, LISA, VCT, property, sales, debts) still pass on the cards folded under each panel's *Show the working*.

## Phase 5 golden cases and the balance sheet on random households (FAT-112)

Golden cases `projection-095` to `projection-098` (phase 5), worked by hand:

- **095**: a surplus building the cash reserve over 5 years. A £42,000 salary with £20,000 a year spent; the reserve earns 3%, and its interest passes the £1,000 savings allowance in year 4 and is taxed at 24%.
- **096**: a general investment account paying out its yield. £150,000 growing 5% (a total return) with a 4% yield paid to the owner as dividends, crossing into the upper dividend rate; the base cost doesn't change.
- **097**: a car losing 15% a year, and net worth falling with it.
- **098**: jointly owned savings, 60/40, over two years. Each owner's share of the interest is taxed at their own rate (higher and basic), and the account counts once on the balance sheet.

`tests/cashflowBalanceSheetProperties.test.ts` runs 150 seeded households, each with its scenario and as the base. The households are FAT-108's, built by `tests/cashflow/randomHousehold.ts`. `withDebtsAndGifts(seed)` adds the following, from a random stream of its own so FAT-108's households don't change:
- mortgages, personal loans and credit cards;
- student loans;
- gifts and inheritances;
- life cover.

The test checks:

- **Validity**: every engine invariant holds. The households cover every kind of debt, student loans repaid and written off, gifts and payouts, a shortfall nothing could fund, and deaths.
- **Reconciliation**: the balance sheet (`balanceSheet`, which the Assets page and the Net assets chart use) holds every asset the engine projects and every debt and student loan. Nothing is unexplained (opening + growth + paid in − taken out = closing), its types add up, and each year's net worth starts where the last ended. The Net assets chart's rows equal it, in today's money too.
- **Conservation**: each year, net worth changes by exactly what came in and grew, less what went out. It is worked out from the year's flows, not from the balances:
  - in: growth after charges, income, gifts and payouts, employer contributions and top-ups, and any shortfall nothing could fund;
  - out: tax, CGT, Lifetime ISA charges, spending other than debt repayments, interest on debts, and transfer charges and fees;
  - student loans: repayments (which are in tax) less interest plus write-offs.

  The same holds over the whole projection. A copy with one flow left out fails on the first household.

## Phase 6 golden cases and the shortfall funding on random households (FAT-117)

Golden cases `projection-099` to `projection-114` (phase 6), worked by hand to the signed-off rules (`docs/cashflow/shortfall-rules.md`):

- **099**: a retiree funded from an ISA, then the pension (ISA First), the pension as an UFPLS.
- **100**: a pension draw crossing into the higher rate band (Pension First, on top of a £40,000 DB pension).
- **101**: a general account sold up to the CGT exempt amount, then more at 18%.
- **102**: everything runs out with a gap left: essential spending unpaid.
- **103**: savings run out with discretionary spending left unpaid first.
- **104**: a pension step stopping at the personal allowance left and coming back in the basic rate band.
- **105**: a VCT held back in its holding period, drawn once it ends.
- **106, 107**: a cash account's "Keep at least" kept, then used when "Use cash below its floors" is on; and kept, with spending unpaid, when it's off.
- **108 to 113**: each strategy on the same household (Standard order, ISA First, Pension First, Preserve Pension, Natural Yield, Custom).
- **114**: Equalised: a couple's pension draws shared so their taxable incomes end level.

The golden harness takes the strategy, discretionary spending, "Keep at least", a fixed term's end and the scenario's draw order choices. It reports each plan's draws (`<plan>.autoDrawn`, and by line of the order, e.g. `sipp.personalAllowance.gross`), what was held back, the reserves' floors, and the spending left unpaid.

`tests/cashflowFundingProperties.test.ts` runs 120 seeded households: FAT-108's, with essential and discretionary spending and random funding choices (every strategy and a random Custom order, floors, fixed terms, the held-back switches, plans left out or put back). It checks:

- **Validity**: every engine invariant holds (no negative assets, cash conserved) and every household settles, and seed 241, which swung either side of covered, settles too.
- **Draws**: never more than a plan held; a plan left out, or held back, is never drawn.
- **Exact cover**: a year that draws ends with the reserves no higher than their floors (a couple's together), and a year with spending unpaid has used all the cash it was allowed to. A client's final year is left out, since what passes on a death comes at the end of it.
- **Discretionary first**: essential spending is never left unpaid while discretionary spending is paid.
- **Determinism**: the same household gives the same projection, and its input isn't changed.

The golden cases and property tests found these, fixed with regression tests:

- Natural Yield on an account that reinvests: the yield paid out was lost (it left the account but never reached the cash reserve), and the year recorded the yield asked for rather than what was paid.
- Equalised levelled the incomes to within £1, not a penny.
- A general account sale that starts within the CGT exempt amount was costed as tax-free throughout, so its line of the order showed no tax.
- Every investment bond was held back as if a surrender were planned, so bonds were never drawn by default.
- Income ending exactly at the top of the basic rate band flipped the personal savings allowance between £1,000 and £500 from run to run, so the year never settled and showed a small unpaid amount.
- The settling now takes a secant step where each £1 asked for raises more or less than £1 (a bond past its allowance), rather than swinging either side for many runs.
- The Summary and Outflow tabs counted reinvested investment income as money left for the cash reserve (`tests/cashflowKeptIncome.test.ts`).
- One household in 300 (seed 241) never settled. Its cash account drawn in 2044–2047 moves each next year's balance, and 2044's tax steps at a band's edge, so no need left the year short by exactly nothing, and it swung either side without end. After three quarters of the runs (past the 56 any other household needs), a year that has swung from short to covered keeps the draws that covered it, if they leave no more than half a percent of its need over. Seed 241 now settles £1 to £15 over its floors in those years.

## Net assets chart (FAT-111)

`tests/cashflowNetAssetsChart.test.tsx` covers:

- **The ticket's done-when**: for each projected year, nominal and in today's money, the chart's assets, owed and net assets equal the year's balance sheet totals, and the types add up to the assets.
- **Types**: a cash ISA counts as cash, a car as other assets.
- **The hover card**, and the inheritance note in the year it arrives.
- **On the scenario page**:
  - the Chart switch and its key;
  - `?chart=assets`;
  - the figures table against the balance sheet;
  - today's money.

`tests/cashflowAssetsPage.test.tsx` adds:

- the header's net worth, assets and owed;
- the Visual's pensions block;
- the owed bar's width as a share of what they own;
- the line naming each debt.

## Live checks against dev

The screen and repository tests use stand-ins for Supabase, so they can't tell whether the real API accepts the app's requests. `tests/live/cashflowLiveQueries.test.ts` runs every repository method against the Supabase project in `.env` (dev), **signed out**. Every table and function refuses a signed-out caller with "permission denied", and nothing is read or written. PostgREST checks the request before that, so any other answer is a bug in the app: an ambiguous or unknown embed (PGRST200/201), a missing column or table, or a function called with the wrong argument names (PGRST202).

- It's skipped in `pnpm test` (it needs the network). Run `pnpm test:live` after any change to the repository or a migration, once the migration is applied to dev.
- It fails if a repository method has no live call, so new methods can't be missed.
- It doesn't replace trying the change signed in: it proves the requests are well-formed, not that the screens behave.
