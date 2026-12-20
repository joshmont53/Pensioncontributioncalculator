# Cash Flow Modeller: settings that can be overridden

<!-- GENERATED from packages/core/src/cashflow/config by `pnpm docs:config-keys`. Do not edit by hand. -->

Every value below can be overridden as an adviser default, for a case, or for a scenario, for any range of tax years (`assumption_overrides`). Overrides outside the range are refused. Rates are stored as fractions (2% = 0.02). £ figures can instead have an uprating rule (frozen, CPI, RPI, earnings, triple lock or a fixed % a year). "Used by" is config/usage.ts: what reads the setting now, or the phase that will.

167 settings.

## Economic assumptions

| Key | Setting | Default | Basis | Allowed | Used by |
|---|---|---|---|---|---|
| `economic.cpi` | CPI inflation | 2% from 2026/27 | Bank of England inflation target | -20% to 20% | Tax table projection; Income escalation; Real terms; Defined benefit pensions; Annuities in payment; Defined contribution pensions |
| `economic.rpi` | RPI inflation | 3% from 2026/27; same as CPI inflation from 2030/31 | About CPI + 1% until RPI’s method is aligned with CPIH from February 2030; the same as CPI from 2030/31 | -20% to 20% | Tax table projection; Income escalation; Defined benefit pensions; Annuities in payment; Protection premiums |
| `economic.earnings` | Average earnings growth | 3.5% from 2026/27 | Long-run earnings growth assumption | -20% to 20% | Tax table projection; Income escalation |
| `economic.salaryGrowth` | Salary growth | 3.5% from 2026/27 | In line with average earnings growth | -20% to 20% | Income escalation |
| `economic.investmentReturn` | Investment bond return | 5% from 2026/27 | FCA intermediate projection rate (COBS 13 Annex 2) | -20% to 20% | Investment bonds |
| `economic.riskReturn1` | Risk level 1: Very cautious | 2% from 2026/27 | Adviser assumption (FAT-171, 2026-12-14): 1% a step from Balanced’s 5% | -20% to 20% | Investments; Defined contribution pensions; planned: Phase 8c: Monte Carlo and the market shock (FAT-181) |
| `economic.riskReturn2` | Risk level 2: Cautious | 3% from 2026/27 | Adviser assumption (FAT-171, 2026-12-14): 1% a step from Balanced’s 5% | -20% to 20% | Investments; Defined contribution pensions; planned: Phase 8c: Monte Carlo and the market shock (FAT-181) |
| `economic.riskReturn3` | Risk level 3: Moderately cautious | 4% from 2026/27 | Adviser assumption (FAT-171, 2026-12-14): 1% a step from Balanced’s 5% | -20% to 20% | Investments; Defined contribution pensions; planned: Phase 8c: Monte Carlo and the market shock (FAT-181) |
| `economic.riskReturn4` | Risk level 4: Balanced | 5% from 2026/27 | FCA intermediate projection rate (COBS 13 Annex 2); the other levels 1% a step (adviser assumption, 2026-12-14) | -20% to 20% | Investments; Defined contribution pensions; planned: Phase 8c: Monte Carlo and the market shock (FAT-181) |
| `economic.riskReturn5` | Risk level 5: Moderately adventurous | 6% from 2026/27 | Adviser assumption (FAT-171, 2026-12-14): 1% a step from Balanced’s 5% | -20% to 20% | Investments; Defined contribution pensions; planned: Phase 8c: Monte Carlo and the market shock (FAT-181) |
| `economic.riskReturn6` | Risk level 6: Adventurous | 7% from 2026/27 | Adviser assumption (FAT-171, 2026-12-14): 1% a step from Balanced’s 5% | -20% to 20% | Investments; Defined contribution pensions; planned: Phase 8c: Monte Carlo and the market shock (FAT-181) |
| `economic.riskReturn7` | Risk level 7: Very adventurous | 8% from 2026/27 | Adviser assumption (FAT-171, 2026-12-14): 1% a step from Balanced’s 5% | -20% to 20% | Investments; Defined contribution pensions; planned: Phase 8c: Monte Carlo and the market shock (FAT-181) |
| `economic.cashReturn` | Cash interest | 3% from 2026/27 | Adviser assumption | -20% to 20% | Cash accounts; Cash reserves |
| `economic.propertyGrowth` | Property growth | 3% from 2026/27 | Adviser assumption | -20% to 20% | Property |
| `economic.rentalGrowth` | Rental growth | 3% from 2026/27 | Adviser assumption | -20% to 20% | Income escalation; Rental income |
| `economic.businessGrowth` | Business value growth | 2% from 2026/27 | Adviser assumption | -20% to 20% | Other assets |
| `economic.tripleLockMinimum` | Triple lock minimum increase | 2.5% from 2026/27 | Triple lock policy | -20% to 20% | Tax table projection |
| `economic.rentalVoidMonths` | Rental void months | 0 months from 2026/27 | Adviser assumption (agreed 2026-12-08): no void unless the adviser enters one | 0 months to 12 months | Rental income |
| `economic.propertySaleCosts` | Property sale costs | 2% from 2026/27 | Adviser assumption (agreed 2026-12-09) | 0% to 20% | Property sales |
| `economic.baseRate` | Bank of England base rate | 3.75% from 2026/27 | Adviser assumption (FAT-101, 2026-12-12): about the Bank Rate in 2026; review against the Bank of England | 0% to 20% | Mortgages and loans |
| `funding.strategy` | Shortfall funding strategy | 0 from 2026/27 | Adviser sign-off of the shortfall funding rules (FAT-113, 2026-12-14): the Standard order | 0 to 6, whole | Shortfall funding |
| `funding.reserveFloor` | Cash reserve floor | £0 from 2026/27 | Adviser sign-off of the shortfall funding rules (FAT-113, 2026-12-14) | £0 to £100,000,000 | Shortfall funding |
| `funding.reserveFloorMonths` | Cash reserve floor: months of essential spending | 6 months from 2026/27 | Adviser sign-off of the shortfall funding rules (FAT-113, 2026-12-14) | 0 months to 120 months | Shortfall funding |
| `funding.useCashBelowFloors` | Use cash below its floors before leaving spending unpaid | 1 from 2026/27 | Adviser sign-off of the shortfall funding rules (FAT-113, 2026-12-14) | 0 or 1 | Shortfall funding |
| `funding.holdBackVentureCapital` | Hold back VCT, EIS and SEIS in their holding period | 1 from 2026/27 | Adviser sign-off of the shortfall funding rules (FAT-113, 2026-12-14) | 0 or 1 | Shortfall funding |
| `funding.holdBackLisa` | Hold back Lifetime ISAs before the charge-free age | 1 from 2026/27 | Adviser sign-off of the shortfall funding rules (FAT-113, 2026-12-14) | 0 or 1 | Shortfall funding |
| `funding.holdBackFixedTerm` | Hold back fixed-term accounts until they end | 1 from 2026/27 | Adviser sign-off of the shortfall funding rules (FAT-113, 2026-12-14) | 0 or 1 | Shortfall funding |
| `funding.holdBackBondSurrender` | Hold back a bond with a surrender planned | 1 from 2026/27 | Adviser sign-off of the shortfall funding rules (FAT-113, 2026-12-14) | 0 or 1 | Shortfall funding |
| `economic.annuityLevel55` | Annuity rate at 55, level | 5.8% from 2026/27 | Starting figure approved with the FAT-200 design (2026-12-20): typical single-life quotes; review against current quotes | 0% to 30% | Buying an annuity from a DC pension |
| `economic.annuityLevel60` | Annuity rate at 60, level | 6.4% from 2026/27 | Starting figure approved with the FAT-200 design (2026-12-20): typical single-life quotes; review against current quotes | 0% to 30% | Buying an annuity from a DC pension |
| `economic.annuityLevel65` | Annuity rate at 65, level | 7.3% from 2026/27 | Starting figure approved with the FAT-200 design (2026-12-20): typical single-life quotes; review against current quotes | 0% to 30% | Buying an annuity from a DC pension |
| `economic.annuityLevel70` | Annuity rate at 70, level | 8.4% from 2026/27 | Starting figure approved with the FAT-200 design (2026-12-20): typical single-life quotes; review against current quotes | 0% to 30% | Buying an annuity from a DC pension |
| `economic.annuityLevel75` | Annuity rate at 75, level | 9.8% from 2026/27 | Starting figure approved with the FAT-200 design (2026-12-20): typical single-life quotes; review against current quotes | 0% to 30% | Buying an annuity from a DC pension |
| `economic.annuityLevel80` | Annuity rate at 80, level | 11.6% from 2026/27 | Starting figure approved with the FAT-200 design (2026-12-20): typical single-life quotes; review against current quotes | 0% to 30% | Buying an annuity from a DC pension |
| `economic.annuityLevel85` | Annuity rate at 85, level | 13.8% from 2026/27 | Starting figure approved with the FAT-200 design (2026-12-20): typical single-life quotes; review against current quotes | 0% to 30% | Buying an annuity from a DC pension |
| `economic.annuityRising55` | Annuity rate at 55, rising with RPI or CPI | 3.3% from 2026/27 | Starting figure approved with the FAT-200 design (2026-12-20): typical single-life quotes; review against current quotes | 0% to 30% | Buying an annuity from a DC pension |
| `economic.annuityRising60` | Annuity rate at 60, rising with RPI or CPI | 3.9% from 2026/27 | Starting figure approved with the FAT-200 design (2026-12-20): typical single-life quotes; review against current quotes | 0% to 30% | Buying an annuity from a DC pension |
| `economic.annuityRising65` | Annuity rate at 65, rising with RPI or CPI | 4.7% from 2026/27 | Starting figure approved with the FAT-200 design (2026-12-20): typical single-life quotes; review against current quotes | 0% to 30% | Buying an annuity from a DC pension |
| `economic.annuityRising70` | Annuity rate at 70, rising with RPI or CPI | 5.9% from 2026/27 | Starting figure approved with the FAT-200 design (2026-12-20): typical single-life quotes; review against current quotes | 0% to 30% | Buying an annuity from a DC pension |
| `economic.annuityRising75` | Annuity rate at 75, rising with RPI or CPI | 7.3% from 2026/27 | Starting figure approved with the FAT-200 design (2026-12-20): typical single-life quotes; review against current quotes | 0% to 30% | Buying an annuity from a DC pension |
| `economic.annuityRising80` | Annuity rate at 80, rising with RPI or CPI | 9.1% from 2026/27 | Starting figure approved with the FAT-200 design (2026-12-20): typical single-life quotes; review against current quotes | 0% to 30% | Buying an annuity from a DC pension |
| `economic.annuityRising85` | Annuity rate at 85, rising with RPI or CPI | 11.3% from 2026/27 | Starting figure approved with the FAT-200 design (2026-12-20): typical single-life quotes; review against current quotes | 0% to 30% | Buying an annuity from a DC pension |

## Tax figures

Defaults are the shipped tax tables (see [tax-tables.md](tax-tables.md) for values and sources).


### Income tax

| Key | Setting | Unit | Allowed | Rule | Used by |
|---|---|---|---|---|---|
| `incomeTax.personalAllowance` | Personal allowance | £ a year | £0 to £100,000,000 | yes | Income tax on non-savings income; Income tax on savings income |
| `incomeTax.basicRateLimit` | Basic rate band (above the personal allowance) | £ a year | £0 to £100,000,000 | yes | Income tax on non-savings income; Income tax on savings income |
| `incomeTax.additionalRateThreshold` | Additional rate threshold (taxable income) | £ a year | £0 to £100,000,000 | yes | Income tax on non-savings income; Income tax on savings income |
| `incomeTax.personalAllowanceIncomeLimit` | Personal allowance taper starts (adjusted net income) | £ a year | £0 to £100,000,000 | yes | Income tax on non-savings income; Income tax on savings income |
| `incomeTax.basicRate` | Basic rate | rate | 0% to 100% |  | Income tax on non-savings income; Pension contributions; Gift Aid donations |
| `incomeTax.higherRate` | Higher rate | rate | 0% to 100% |  | Income tax on non-savings income |
| `incomeTax.additionalRate` | Additional rate | rate | 0% to 100% |  | Income tax on non-savings income |
| `incomeTax.allowancesAgainstOtherIncomeFirst` | Allowances set against other income before savings and dividends | yes/no (1/0) | 0 or 1 |  | Income tax on dividends, and the order the personal allowance is set against income (FAT-75) |
| `incomeTax.marriageAllowance` | Marriage allowance (transferable) | £ a year | £0 to £100,000,000 | yes | Phase 3f: reliefs |
| `incomeTax.blindPersonsAllowance` | Blind person's allowance | £ a year | £0 to £100,000,000 | yes | Phase 3f: reliefs |

### Savings income

| Key | Setting | Unit | Allowed | Rule | Used by |
|---|---|---|---|---|---|
| `savings.startingRateBand` | Starting rate for savings band | £ a year | £0 to £100,000,000 | yes | Income tax on savings income; Income tax on investment bond gains |
| `savings.startingRate` | Starting rate for savings | rate | 0% to 100% |  | Income tax on savings income; Income tax on investment bond gains |
| `savings.basicRate` | Savings basic rate | rate | 0% to 100% |  | Income tax on savings income; Income tax on investment bond gains |
| `savings.higherRate` | Savings higher rate | rate | 0% to 100% |  | Income tax on savings income; Income tax on investment bond gains |
| `savings.additionalRate` | Savings additional rate | rate | 0% to 100% |  | Income tax on savings income; Income tax on investment bond gains |
| `savings.personalSavingsAllowanceBasic` | Personal savings allowance: basic rate taxpayer | £ a year | £0 to £100,000,000 | yes | Income tax on savings income; Income tax on investment bond gains |
| `savings.personalSavingsAllowanceHigher` | Personal savings allowance: higher rate taxpayer | £ a year | £0 to £100,000,000 | yes | Income tax on savings income; Income tax on investment bond gains |
| `savings.personalSavingsAllowanceAdditional` | Personal savings allowance: additional rate taxpayer | £ a year | £0 to £100,000,000 | yes | Income tax on savings income; Income tax on investment bond gains |

### Dividends

| Key | Setting | Unit | Allowed | Rule | Used by |
|---|---|---|---|---|---|
| `dividends.allowance` | Dividend allowance | £ a year | £0 to £100,000,000 | yes | Income tax on dividends, and the order the personal allowance is set against income (FAT-75) |
| `dividends.ordinaryRate` | Dividend ordinary rate | rate | 0% to 100% |  | Income tax on dividends, and the order the personal allowance is set against income (FAT-75) |
| `dividends.upperRate` | Dividend upper rate | rate | 0% to 100% |  | Income tax on dividends, and the order the personal allowance is set against income (FAT-75) |
| `dividends.additionalRate` | Dividend additional rate | rate | 0% to 100% |  | Income tax on dividends, and the order the personal allowance is set against income (FAT-75) |

### Property income

| Key | Setting | Unit | Allowed | Rule | Used by |
|---|---|---|---|---|---|
| `property.basicRate` | Property basic rate | rate | 0% to 100% |  | Income tax on property income; The Section 24 tax reduction on residential finance costs, at the basic rate or the property basic rate (FAT-80) |
| `property.higherRate` | Property higher rate | rate | 0% to 100% |  | Income tax on property income |
| `property.additionalRate` | Property additional rate | rate | 0% to 100% |  | Income tax on property income |
| `property.propertyAllowance` | Property allowance | £ a year | £0 to £100,000,000 | yes | Income tax on property income |
| `property.rentARoomLimit` | Rent a Room limit | £ a year | £0 to £100,000,000 | yes | Income tax on property income |

### Trading income

| Key | Setting | Unit | Allowed | Rule | Used by |
|---|---|---|---|---|---|
| `trading.tradingAllowance` | Trading allowance | £ a year | £0 to £100,000,000 | yes | Taxable trading profit |

### National Insurance

| Key | Setting | Unit | Allowed | Rule | Used by |
|---|---|---|---|---|---|
| `ni.primaryThreshold` | Class 1 primary threshold (employee) | £ a year | £0 to £100,000,000 | yes | National Insurance |
| `ni.upperEarningsLimit` | Class 1 upper earnings limit | £ a year | £0 to £100,000,000 | yes | National Insurance |
| `ni.lowerEarningsLimitWeekly` | Lower earnings limit (State Pension qualifying year) | £ a week | £0 to £100,000 | yes | State Pension |
| `ni.employeeMainRate` | Employee rate (PT to UEL) | rate | 0% to 100% |  | National Insurance |
| `ni.employeeUpperRate` | Employee rate (above UEL) | rate | 0% to 100% |  | National Insurance |
| `ni.secondaryThreshold` | Employer secondary threshold | £ a year | £0 to £100,000,000 | yes | Phase 3f: reliefs |
| `ni.employerRate` | Employer rate | rate | 0% to 100% |  | Phase 3f: reliefs |
| `ni.class4LowerProfitsLimit` | Class 4 lower profits limit | £ a year | £0 to £100,000,000 | yes | National Insurance |
| `ni.class4UpperProfitsLimit` | Class 4 upper profits limit | £ a year | £0 to £100,000,000 | yes | National Insurance |
| `ni.class4MainRate` | Class 4 main rate | rate | 0% to 100% |  | National Insurance |
| `ni.class4UpperRate` | Class 4 rate above upper profits limit | rate | 0% to 100% |  | National Insurance |
| `ni.class2SmallProfitsThreshold` | Class 2 small profits threshold | £ a year | £0 to £100,000,000 | yes | State Pension |
| `ni.class2VoluntaryWeekly` | Class 2 voluntary rate | £ a week | £0 to £100,000 | yes | Phase 4: voluntary NI contributions as an outgoing |
| `ni.class3Weekly` | Class 3 voluntary rate | £ a week | £0 to £100,000 | yes | Phase 4: voluntary NI contributions as an outgoing |
| `ni.salarySacrificeNicExemptCap` | Salary sacrifice pension contributions free of NI (cap) | £ a year | £0 to £100,000,000 | yes | Pension contributions |

### Capital gains tax

| Key | Setting | Unit | Allowed | Rule | Used by |
|---|---|---|---|---|---|
| `cgt.annualExemptAmount` | Annual exempt amount | £ a year | £0 to £100,000,000 | yes | Capital gains tax |
| `cgt.basicRate` | Rate within the basic rate band | rate | 0% to 100% |  | Capital gains tax |
| `cgt.higherRate` | Rate above the basic rate band | rate | 0% to 100% |  | Capital gains tax |
| `cgt.badrRate` | Business Asset Disposal Relief rate | rate | 0% to 100% |  | Phase 5: business assets, reliefs on their disposal |
| `cgt.badrLifetimeLimit` | Business Asset Disposal Relief lifetime limit | £ a year | £0 to £100,000,000 | yes | Phase 5: business assets, reliefs on their disposal |
| `cgt.investorsReliefRate` | Investors' relief rate | rate | 0% to 100% |  | Phase 5: business assets, reliefs on their disposal |
| `cgt.investorsReliefLifetimeLimit` | Investors' relief lifetime limit | £ a year | £0 to £100,000,000 | yes | Phase 5: business assets, reliefs on their disposal |
| `cgt.foundersReliefRate` | Founders' relief rate | rate | 0% to 100% |  | Phase 5: business assets, reliefs on their disposal |
| `cgt.prrFinalPeriodMonths` | Private residence relief: final period of ownership | months | 0 months to 120 months, whole |  | Property sales |
| `cgt.chattelsExemption` | Chattels exemption | £ a year | £0 to £100,000,000 | yes | Other assets |
| `cgt.foundersReliefLifetimeLimit` | Founders' relief lifetime limit | £ a year | £0 to £100,000,000 | yes | Phase 5: business assets, reliefs on their disposal |

### Inheritance tax

| Key | Setting | Unit | Allowed | Rule | Used by |
|---|---|---|---|---|---|
| `iht.nilRateBand` | Nil rate band | £ a year | £0 to £100,000,000 | yes | Phase 8: inheritance tax |
| `iht.residenceNilRateBand` | Residence nil rate band | £ a year | £0 to £100,000,000 | yes | Phase 8: inheritance tax |
| `iht.rnrbTaperThreshold` | Residence nil rate band taper starts (estate value) | £ a year | £0 to £100,000,000 | yes | Phase 8: inheritance tax |
| `iht.rate` | Death rate | rate | 0% to 100% |  | Phase 8: inheritance tax |
| `iht.charityRate` | Reduced rate (10%+ of net estate to charity) | rate | 0% to 100% |  | Phase 8: inheritance tax |
| `iht.lifetimeRate` | Chargeable lifetime transfers rate | rate | 0% to 100% |  | Phase 8: inheritance tax |
| `iht.aprBprAllowance` | 100% agricultural and business property relief allowance | £ a year | £0 to £100,000,000 | yes | Phase 8: inheritance tax |
| `iht.aprBprReliefAboveAllowance` | APR/BPR relief above the allowance | rate | 0% to 100% |  | Phase 8: inheritance tax |
| `iht.aimSharesRelief` | BPR on AIM and other unlisted-market shares | rate | 0% to 100% |  | Phase 8: inheritance tax |
| `iht.pensionsInEstate` | Unused pension funds and death benefits in the estate | yes/no (1/0) | 0 or 1 |  | Phase 8: inheritance tax |
| `iht.annualExemption` | Gifts: annual exemption | £ a year | £0 to £100,000,000 | yes | Phase 8: inheritance tax |
| `iht.smallGiftsExemption` | Gifts: small gifts per person | £ a year | £0 to £100,000,000 | yes | Phase 8: inheritance tax |

### Pensions

| Key | Setting | Unit | Allowed | Rule | Used by |
|---|---|---|---|---|---|
| `pensions.annualAllowance` | Annual allowance | £ a year | £0 to £100,000,000 | yes | The pension annual allowance |
| `pensions.moneyPurchaseAnnualAllowance` | Money purchase annual allowance | £ a year | £0 to £100,000,000 | yes | The pension annual allowance |
| `pensions.taperThresholdIncome` | Tapered AA: threshold income | £ a year | £0 to £100,000,000 | yes | The pension annual allowance |
| `pensions.taperAdjustedIncome` | Tapered AA: adjusted income | £ a year | £0 to £100,000,000 | yes | The pension annual allowance |
| `pensions.taperMinimumAllowance` | Tapered AA: minimum | £ a year | £0 to £100,000,000 | yes | The pension annual allowance |
| `pensions.lumpSumAllowance` | Lump sum allowance (max tax-free cash) | £ a year | £0 to £100,000,000 | yes | Defined benefit pensions; Defined contribution pensions |
| `pensions.lumpSumDeathBenefitAllowance` | Lump sum and death benefit allowance | £ a year | £0 to £100,000,000 | yes | Defined benefit pensions; Defined contribution pensions; planned: Phase 8: lump sum death benefits |
| `pensions.smallPotLimit` | Small pot lump sum: most a pot can be | £ a year | £0 to £100,000,000 | yes | Defined contribution pensions |
| `pensions.reliefBasicAmount` | Gross contributions relievable with no earnings | £ a year | £0 to £100,000,000 | yes | Pension contributions |
| `pensions.normalMinimumPensionAge` | Normal minimum pension age | age | 16 to 100, whole |  | Defined benefit pensions; Defined contribution pensions |
| `pensions.deathBenefitTaxFreeAge` | Age at death before which inherited pensions are paid free of income tax | age | 16 to 100, whole |  | Phase 8: income tax on pensions inherited on a death at 75 or over (shown on the drill-down’s pension cards from FAT-110) |
| `pensions.pensionTaxAllowanceThreshold` | Pension Tax Allowance: income up to which the full credit applies | £ a year | £0 to £100,000,000 | yes | Phase 4: contribution checks |
| `pensions.pensionTaxAllowanceTaperEnd` | Pension Tax Allowance: income at which the credit is fully withdrawn | £ a year | £0 to £100,000,000 | yes | Phase 4: contribution checks |

### State Pension

| Key | Setting | Unit | Allowed | Rule | Used by |
|---|---|---|---|---|---|
| `statePension.newFullWeekly` | New State Pension (full rate) | £ a week | £0 to £100,000 | yes | State Pension |
| `statePension.basicFullWeekly` | Basic State Pension (full rate, pre-2016 pensioners) | £ a week | £0 to £100,000 | yes | State Pension |
| `statePension.deferralIncreasePer9Weeks` | Deferral increase for every 9 weeks put off (new State Pension) | rate | 0% to 100% |  | State Pension |

### ISAs

| Key | Setting | Unit | Allowed | Rule | Used by |
|---|---|---|---|---|---|
| `isa.annualLimit` | ISA subscription limit | £ a year | £0 to £100,000,000 | yes | The ISA allowance; Payments into ISAs and cash ISAs |
| `isa.cashLimitUnder65` | Cash ISA limit (under 65) | £ a year | £0 to £100,000,000 | yes | Payments into ISAs and cash ISAs |
| `isa.juniorLimit` | Junior ISA limit | £ a year | £0 to £100,000,000 | yes | Phase 4: contribution checks |
| `isa.lifetimeLimit` | Lifetime ISA limit (part of the ISA limit) | £ a year | £0 to £100,000,000 | yes | Lifetime ISAs |
| `isa.lifetimeBonusRate` | Lifetime ISA government bonus | rate | 0% to 100% |  | Lifetime ISAs |
| `isa.lifetimeWithdrawalCharge` | Lifetime ISA withdrawal charge (unauthorised) | rate | 0% to 100% |  | Lifetime ISAs |
| `isa.lifetimeMinContributionAge` | Lifetime ISA: youngest age to pay in | age | 16 to 100, whole |  | Lifetime ISAs |
| `isa.lifetimeMaxContributionAge` | Lifetime ISA: no payments in from age | age | 16 to 100, whole |  | Lifetime ISAs |
| `isa.lifetimeChargeFreeAge` | Lifetime ISA: withdrawals free of the charge from age | age | 16 to 100, whole |  | Lifetime ISAs |

### Venture capital schemes

| Key | Setting | Unit | Allowed | Rule | Used by |
|---|---|---|---|---|---|
| `ventureCapital.eisRate` | EIS income tax relief | rate | 0% to 100% |  | VCT, EIS and SEIS |
| `ventureCapital.eisLimit` | EIS annual limit | £ a year | £0 to £100,000,000 | yes | VCT, EIS and SEIS |
| `ventureCapital.eisLimitKnowledgeIntensive` | EIS annual limit incl. knowledge-intensive | £ a year | £0 to £100,000,000 | yes | Phase 3j: venture capital relief |
| `ventureCapital.seisRate` | SEIS income tax relief | rate | 0% to 100% |  | VCT, EIS and SEIS |
| `ventureCapital.seisLimit` | SEIS annual limit | £ a year | £0 to £100,000,000 | yes | VCT, EIS and SEIS |
| `ventureCapital.vctRate` | VCT income tax relief | rate | 0% to 100% |  | VCT, EIS and SEIS |
| `ventureCapital.vctLimit` | VCT annual limit | £ a year | £0 to £100,000,000 | yes | VCT, EIS and SEIS |
| `ventureCapital.vctHoldingYears` | VCT minimum holding period | years | 1 year to 100 years, whole |  | VCT, EIS and SEIS |
| `ventureCapital.eisHoldingYears` | EIS minimum holding period | years | 1 year to 100 years, whole |  | VCT, EIS and SEIS |
| `ventureCapital.seisHoldingYears` | SEIS minimum holding period | years | 1 year to 100 years, whole |  | VCT, EIS and SEIS |

### Investment bonds

| Key | Setting | Unit | Allowed | Rule | Used by |
|---|---|---|---|---|---|
| `bonds.allowanceRate` | Withdrawal allowance a policy year, as a share of each premium | rate | 0% to 100% |  | Investment bonds |
| `bonds.allowanceYears` | Withdrawal allowance runs for | years | 1 year to 100 years, whole |  | Investment bonds |

### Student loans

| Key | Setting | Unit | Allowed | Rule | Used by |
|---|---|---|---|---|---|
| `studentLoans.plan1Threshold` | Plan 1 repayment threshold | £ a year | £0 to £100,000,000 | yes | Student loans |
| `studentLoans.plan2Threshold` | Plan 2 repayment threshold | £ a year | £0 to £100,000,000 | yes | Student loans |
| `studentLoans.plan4Threshold` | Plan 4 repayment threshold | £ a year | £0 to £100,000,000 | yes | Student loans |
| `studentLoans.plan5Threshold` | Plan 5 repayment threshold | £ a year | £0 to £100,000,000 | yes | Student loans |
| `studentLoans.postgraduateThreshold` | Postgraduate loan repayment threshold | £ a year | £0 to £100,000,000 | yes | Student loans |
| `studentLoans.repaymentRate` | Repayment rate (plans 1, 2, 4, 5) | rate | 0% to 100% |  | Student loans |
| `studentLoans.postgraduateRepaymentRate` | Postgraduate repayment rate | rate | 0% to 100% |  | Student loans |
| `studentLoans.unearnedIncomeThreshold` | Unearned income ignored unless over | £ a year | £0 to £100,000,000 | yes | Student loans |
| `studentLoans.plan1InterestRate` | Plan 1 interest rate (set each 1 September) | rate | 0% to 100% |  | Student loans |
| `studentLoans.plan2InterestRateMin` | Plan 2 interest rate: lowest, on income at or below the threshold (set each 1 September) | rate | 0% to 100% |  | Student loans |
| `studentLoans.plan2InterestRateMax` | Plan 2 interest rate: highest, while studying and on the highest incomes (set each 1 September) | rate | 0% to 100% |  | Student loans |
| `studentLoans.plan2InterestMargin` | Plan 2 interest: most added to the lowest rate, on a sliding scale by income | rate | 0% to 100% |  | Student loans |
| `studentLoans.plan2InterestUpperThreshold` | Plan 2 interest: income from which the most is added | £ a year | £0 to £100,000,000 | yes | Student loans |
| `studentLoans.plan4InterestRate` | Plan 4 interest rate (set each 1 September) | rate | 0% to 100% |  | Student loans |
| `studentLoans.plan5InterestRate` | Plan 5 interest rate (set each 1 September) | rate | 0% to 100% |  | Student loans |
| `studentLoans.postgraduateInterestRate` | Postgraduate Loan interest rate (set each 1 September) | rate | 0% to 100% |  | Student loans |
| `studentLoans.plan1WriteOffYears` | Plan 1 written off after (first loan on or after 1 September 2006) | years | 1 year to 100 years, whole |  | Student loans |
| `studentLoans.plan2WriteOffYears` | Plan 2 written off after | years | 1 year to 100 years, whole |  | Student loans |
| `studentLoans.plan4WriteOffYears` | Plan 4 written off after | years | 1 year to 100 years, whole |  | Student loans |
| `studentLoans.plan5WriteOffYears` | Plan 5 written off after | years | 1 year to 100 years, whole |  | Student loans |
| `studentLoans.postgraduateWriteOffYears` | Postgraduate Loan written off after | years | 1 year to 100 years, whole |  | Student loans |
| `studentLoans.writeOffAge` | Older Plan 1 and Plan 4 loans written off at age | age | 16 to 100, whole |  | Student loans |
