# Cash Flow Modeller: settings that can be overridden

<!-- GENERATED from packages/core/src/cashflow/config by `pnpm docs:config-keys`. Do not edit by hand. -->

Every value below can be overridden as an adviser default, for a case, or for a scenario, for any range of tax years (`assumption_overrides`). Overrides outside the range are refused. Rates are stored as fractions (2% = 0.02).

108 settings.

## Economic assumptions

| Key | Setting | Default | Basis | Allowed |
|---|---|---|---|---|
| `economic.cpi` | CPI inflation | 2% from 2026/27 | Bank of England inflation target | -20% to 20% |
| `economic.rpi` | RPI inflation | 3% from 2026/27; same as CPI inflation from 2030/31 | About CPI + 1% until RPI’s method is aligned with CPIH from February 2030; the same as CPI from 2030/31 | -20% to 20% |
| `economic.earnings` | Average earnings growth | 3.5% from 2026/27 | Long-run earnings growth assumption | -20% to 20% |
| `economic.salaryGrowth` | Salary growth | 3.5% from 2026/27 | In line with average earnings growth | -20% to 20% |
| `economic.investmentReturn` | Investment return (ISA, GIA) | 5% from 2026/27 | FCA intermediate projection rate (COBS 13 Annex 2) | -20% to 20% |
| `economic.pensionReturn` | Pension fund return | 5% from 2026/27 | FCA intermediate projection rate (COBS 13 Annex 2) | -20% to 20% |
| `economic.cashReturn` | Cash interest | 3% from 2026/27 | Adviser assumption | -20% to 20% |
| `economic.propertyGrowth` | Property growth | 3% from 2026/27 | Adviser assumption | -20% to 20% |
| `economic.rentalGrowth` | Rental growth | 3% from 2026/27 | Adviser assumption | -20% to 20% |
| `economic.businessGrowth` | Business value growth | 2% from 2026/27 | Adviser assumption | -20% to 20% |
| `economic.tripleLockMinimum` | Triple lock minimum increase | 2.5% from 2026/27 | Triple lock policy | -20% to 20% |

## Tax figures

Defaults are the shipped tax tables (see [tax-tables.md](tax-tables.md) for values and sources).


### Income tax

| Key | Setting | Unit | Allowed |
|---|---|---|---|
| `incomeTax.personalAllowance` | Personal allowance | £ a year | £0 to £100,000,000 |
| `incomeTax.basicRateLimit` | Basic rate band (above the personal allowance) | £ a year | £0 to £100,000,000 |
| `incomeTax.additionalRateThreshold` | Additional rate threshold (taxable income) | £ a year | £0 to £100,000,000 |
| `incomeTax.personalAllowanceIncomeLimit` | Personal allowance taper starts (adjusted net income) | £ a year | £0 to £100,000,000 |
| `incomeTax.basicRate` | Basic rate | rate | 0% to 100% |
| `incomeTax.higherRate` | Higher rate | rate | 0% to 100% |
| `incomeTax.additionalRate` | Additional rate | rate | 0% to 100% |
| `incomeTax.marriageAllowance` | Marriage allowance (transferable) | £ a year | £0 to £100,000,000 |
| `incomeTax.blindPersonsAllowance` | Blind person's allowance | £ a year | £0 to £100,000,000 |

### Savings income

| Key | Setting | Unit | Allowed |
|---|---|---|---|
| `savings.startingRateBand` | Starting rate for savings band | £ a year | £0 to £100,000,000 |
| `savings.startingRate` | Starting rate for savings | rate | 0% to 100% |
| `savings.basicRate` | Savings basic rate | rate | 0% to 100% |
| `savings.higherRate` | Savings higher rate | rate | 0% to 100% |
| `savings.additionalRate` | Savings additional rate | rate | 0% to 100% |
| `savings.personalSavingsAllowanceBasic` | Personal savings allowance: basic rate taxpayer | £ a year | £0 to £100,000,000 |
| `savings.personalSavingsAllowanceHigher` | Personal savings allowance: higher rate taxpayer | £ a year | £0 to £100,000,000 |
| `savings.personalSavingsAllowanceAdditional` | Personal savings allowance: additional rate taxpayer | £ a year | £0 to £100,000,000 |

### Dividends

| Key | Setting | Unit | Allowed |
|---|---|---|---|
| `dividends.allowance` | Dividend allowance | £ a year | £0 to £100,000,000 |
| `dividends.ordinaryRate` | Dividend ordinary rate | rate | 0% to 100% |
| `dividends.upperRate` | Dividend upper rate | rate | 0% to 100% |
| `dividends.additionalRate` | Dividend additional rate | rate | 0% to 100% |

### Property income

| Key | Setting | Unit | Allowed |
|---|---|---|---|
| `property.basicRate` | Property basic rate | rate | 0% to 100% |
| `property.higherRate` | Property higher rate | rate | 0% to 100% |
| `property.additionalRate` | Property additional rate | rate | 0% to 100% |
| `property.propertyAllowance` | Property allowance | £ a year | £0 to £100,000,000 |
| `property.rentARoomLimit` | Rent a Room limit | £ a year | £0 to £100,000,000 |

### Trading income

| Key | Setting | Unit | Allowed |
|---|---|---|---|
| `trading.tradingAllowance` | Trading allowance | £ a year | £0 to £100,000,000 |

### National Insurance

| Key | Setting | Unit | Allowed |
|---|---|---|---|
| `ni.primaryThreshold` | Class 1 primary threshold (employee) | £ a year | £0 to £100,000,000 |
| `ni.upperEarningsLimit` | Class 1 upper earnings limit | £ a year | £0 to £100,000,000 |
| `ni.lowerEarningsLimitWeekly` | Lower earnings limit (State Pension qualifying year) | £ a week | £0 to £100,000 |
| `ni.employeeMainRate` | Employee rate (PT to UEL) | rate | 0% to 100% |
| `ni.employeeUpperRate` | Employee rate (above UEL) | rate | 0% to 100% |
| `ni.secondaryThreshold` | Employer secondary threshold | £ a year | £0 to £100,000,000 |
| `ni.employerRate` | Employer rate | rate | 0% to 100% |
| `ni.class4LowerProfitsLimit` | Class 4 lower profits limit | £ a year | £0 to £100,000,000 |
| `ni.class4UpperProfitsLimit` | Class 4 upper profits limit | £ a year | £0 to £100,000,000 |
| `ni.class4MainRate` | Class 4 main rate | rate | 0% to 100% |
| `ni.class4UpperRate` | Class 4 rate above upper profits limit | rate | 0% to 100% |
| `ni.class2SmallProfitsThreshold` | Class 2 small profits threshold | £ a year | £0 to £100,000,000 |
| `ni.class2VoluntaryWeekly` | Class 2 voluntary rate | £ a week | £0 to £100,000 |
| `ni.class3Weekly` | Class 3 voluntary rate | £ a week | £0 to £100,000 |
| `ni.salarySacrificeNicExemptCap` | Salary sacrifice pension contributions free of NI (cap) | £ a year | £0 to £100,000,000 |

### Capital gains tax

| Key | Setting | Unit | Allowed |
|---|---|---|---|
| `cgt.annualExemptAmount` | Annual exempt amount | £ a year | £0 to £100,000,000 |
| `cgt.basicRate` | Rate within the basic rate band | rate | 0% to 100% |
| `cgt.higherRate` | Rate above the basic rate band | rate | 0% to 100% |
| `cgt.badrRate` | Business Asset Disposal Relief rate | rate | 0% to 100% |
| `cgt.badrLifetimeLimit` | Business Asset Disposal Relief lifetime limit | £ a year | £0 to £100,000,000 |
| `cgt.investorsReliefRate` | Investors' relief rate | rate | 0% to 100% |
| `cgt.investorsReliefLifetimeLimit` | Investors' relief lifetime limit | £ a year | £0 to £100,000,000 |
| `cgt.foundersReliefRate` | Founders' relief rate | rate | 0% to 100% |
| `cgt.foundersReliefLifetimeLimit` | Founders' relief lifetime limit | £ a year | £0 to £100,000,000 |

### Inheritance tax

| Key | Setting | Unit | Allowed |
|---|---|---|---|
| `iht.nilRateBand` | Nil rate band | £ a year | £0 to £100,000,000 |
| `iht.residenceNilRateBand` | Residence nil rate band | £ a year | £0 to £100,000,000 |
| `iht.rnrbTaperThreshold` | Residence nil rate band taper starts (estate value) | £ a year | £0 to £100,000,000 |
| `iht.rate` | Death rate | rate | 0% to 100% |
| `iht.charityRate` | Reduced rate (10%+ of net estate to charity) | rate | 0% to 100% |
| `iht.lifetimeRate` | Chargeable lifetime transfers rate | rate | 0% to 100% |
| `iht.aprBprAllowance` | 100% agricultural and business property relief allowance | £ a year | £0 to £100,000,000 |
| `iht.aprBprReliefAboveAllowance` | APR/BPR relief above the allowance | rate | 0% to 100% |
| `iht.aimSharesRelief` | BPR on AIM and other unlisted-market shares | rate | 0% to 100% |
| `iht.pensionsInEstate` | Unused pension funds and death benefits in the estate | yes/no (1/0) | 0 or 1 |
| `iht.annualExemption` | Gifts: annual exemption | £ a year | £0 to £100,000,000 |
| `iht.smallGiftsExemption` | Gifts: small gifts per person | £ a year | £0 to £100,000,000 |

### Pensions

| Key | Setting | Unit | Allowed |
|---|---|---|---|
| `pensions.annualAllowance` | Annual allowance | £ a year | £0 to £100,000,000 |
| `pensions.moneyPurchaseAnnualAllowance` | Money purchase annual allowance | £ a year | £0 to £100,000,000 |
| `pensions.taperThresholdIncome` | Tapered AA: threshold income | £ a year | £0 to £100,000,000 |
| `pensions.taperAdjustedIncome` | Tapered AA: adjusted income | £ a year | £0 to £100,000,000 |
| `pensions.taperMinimumAllowance` | Tapered AA: minimum | £ a year | £0 to £100,000,000 |
| `pensions.lumpSumAllowance` | Lump sum allowance (max tax-free cash) | £ a year | £0 to £100,000,000 |
| `pensions.lumpSumDeathBenefitAllowance` | Lump sum and death benefit allowance | £ a year | £0 to £100,000,000 |
| `pensions.reliefBasicAmount` | Gross contributions relievable with no earnings | £ a year | £0 to £100,000,000 |
| `pensions.normalMinimumPensionAge` | Normal minimum pension age | age | 16 to 100, whole |
| `pensions.pensionTaxAllowanceThreshold` | Pension Tax Allowance: income up to which the full credit applies | £ a year | £0 to £100,000,000 |
| `pensions.pensionTaxAllowanceTaperEnd` | Pension Tax Allowance: income at which the credit is fully withdrawn | £ a year | £0 to £100,000,000 |

### State Pension

| Key | Setting | Unit | Allowed |
|---|---|---|---|
| `statePension.newFullWeekly` | New State Pension (full rate) | £ a week | £0 to £100,000 |
| `statePension.basicFullWeekly` | Basic State Pension (full rate, pre-2016 pensioners) | £ a week | £0 to £100,000 |

### ISAs

| Key | Setting | Unit | Allowed |
|---|---|---|---|
| `isa.annualLimit` | ISA subscription limit | £ a year | £0 to £100,000,000 |
| `isa.cashLimitUnder65` | Cash ISA limit (under 65) | £ a year | £0 to £100,000,000 |
| `isa.juniorLimit` | Junior ISA limit | £ a year | £0 to £100,000,000 |
| `isa.lifetimeLimit` | Lifetime ISA limit (part of the ISA limit) | £ a year | £0 to £100,000,000 |
| `isa.lifetimeBonusRate` | Lifetime ISA government bonus | rate | 0% to 100% |
| `isa.lifetimeWithdrawalCharge` | Lifetime ISA withdrawal charge (unauthorised) | rate | 0% to 100% |

### Venture capital schemes

| Key | Setting | Unit | Allowed |
|---|---|---|---|
| `ventureCapital.eisRate` | EIS income tax relief | rate | 0% to 100% |
| `ventureCapital.eisLimit` | EIS annual limit | £ a year | £0 to £100,000,000 |
| `ventureCapital.eisLimitKnowledgeIntensive` | EIS annual limit incl. knowledge-intensive | £ a year | £0 to £100,000,000 |
| `ventureCapital.seisRate` | SEIS income tax relief | rate | 0% to 100% |
| `ventureCapital.seisLimit` | SEIS annual limit | £ a year | £0 to £100,000,000 |
| `ventureCapital.vctRate` | VCT income tax relief | rate | 0% to 100% |
| `ventureCapital.vctLimit` | VCT annual limit | £ a year | £0 to £100,000,000 |

### Student loans

| Key | Setting | Unit | Allowed |
|---|---|---|---|
| `studentLoans.plan1Threshold` | Plan 1 repayment threshold | £ a year | £0 to £100,000,000 |
| `studentLoans.plan2Threshold` | Plan 2 repayment threshold | £ a year | £0 to £100,000,000 |
| `studentLoans.plan4Threshold` | Plan 4 repayment threshold | £ a year | £0 to £100,000,000 |
| `studentLoans.plan5Threshold` | Plan 5 repayment threshold | £ a year | £0 to £100,000,000 |
| `studentLoans.postgraduateThreshold` | Postgraduate loan repayment threshold | £ a year | £0 to £100,000,000 |
| `studentLoans.repaymentRate` | Repayment rate (plans 1, 2, 4, 5) | rate | 0% to 100% |
| `studentLoans.postgraduateRepaymentRate` | Postgraduate repayment rate | rate | 0% to 100% |
| `studentLoans.unearnedIncomeThreshold` | Unearned income ignored unless over | £ a year | £0 to £100,000,000 |
