# The facts check (FAT-191)

Every row of the FactCoverage board (34 rows: 24 the same, 3 moved, 1 replaced,
6 new) against the app on 12 December 2026, branch `cashflow/phase-0`. The
fields were checked in the code, and the tests listed cover them. *Later* means
the board itself marks the row for a later phase.

| # | Section | The old form | Where it is now | Checked | Tests |
|---|---|---|---|---|---|
| 1 | People | Person form | People › Details (`PersonPanelForm`): first and last name, date of birth, sex, income tax residency, client (two at most), date of death, notes | Same | `cashflowPeople` |
| 2 | People | Relationships | People › Relationships on the person (`PersonRelationships`), 14 kinds, start and end dates, notes | Same | `cashflowPeople`, `cashflowClients` |
| 3 | People | Life expectancy | People › Life expectancy: ONS default or the adviser's age at death, per case | Moved | `cashflowPeople`, `cashflowChart` |
| 4 | People | Pension allowances | People › Pension allowances: LSA and LSDBA used, protection (8 kinds), protected amounts, MPAA date, small pots | Same | `cashflowLumpSumAllowanceUi` |
| 5 | People | Brought forward | People › Brought forward: capital losses, Section 24 finance costs | Moved | `cashflowCgtUi`, `cashflowPropertyUi` |
| 6 | Income | Income form | Income › one form per type (`IncomeForm`); gifts, inheritances and payouts grouped apart | Same | `cashflowIncomes`, `cashflowCapitalInflowsUi` |
| 7 | Pensions | Defined contribution | Pensions › Defined contribution (`DcPensionForm`); new plan in a scenario | Same, with its risk level (FAT-171) | `cashflowDcPensions`, `cashflowScenarioPlansUi`, `cashflowRiskLevels` |
| 8 | Pensions | Defined benefit | Pensions › Defined benefit (`DbPensionForm`) | Same | `cashflowDbPensions` |
| 9 | Pensions | State Pension | Pensions › State Pension (`StatePensionForm`) | Same | `cashflowPensions`, `cashflowPensionsUi` |
| 10 | Pensions | Annuity | Pensions › Annuity (`AnnuityForm`) | Same | `cashflowAnnuities` |
| 11 | Pensions | Pension choices (scenario) | On the record, in each scenario (`PensionChoice`) | Same | `cashflowScenarioChoices` |
| 12 | Pensions | Withdrawal plans (scenario) | DC record › Withdrawals in each scenario (`DcWithdrawalPlans`) | Same | `cashflowDcWithdrawalPlans` |
| 13 | Pensions | Transfers (scenario) | Record › Transfers in each scenario (`PlanTransfers`), and the Transfers page | Same | `cashflowTransfersUi`, `cashflowInvestmentTransfersUi`, `cashflowCashBondTransfersUi`, `cashflowBedAndSippUi` |
| 14 | Contributions | Pension contributions | Contributions page, and on each pension | Same | `cashflowContributionsUi`, `cashflowReliefDisplay` |
| 15 | Contributions | Lifetime ISA payments, Gift Aid | Contributions page | Same | `cashflowLisaUi`, `cashflowGiftAidUi` |
| 16 | Assets | Cash account | Assets › Cash account (`CashAccountForm`) | Same; reserve floor is *later* | `cashflowCashAccountsUi` |
| 17 | Assets | Investment account | Assets › Investment account (`InvestmentForm`) | Same, with its risk level (FAT-171) | `cashflowInvestmentsUi`, `cashflowRiskLevels` |
| 18 | Assets | Subscription lots | Add asset › Details (VCT, EIS, SEIS) and the record (`SubscriptionLots`) | Same | `cashflowVentureCapitalUi`, `cashflowAddAssetUi` |
| 19 | Assets | Sales (scenario) | Record › Sales in each scenario (`InvestmentSales`): an amount or all of it, years, increases, LISA reason | Same | `cashflowInvestmentsUi`, `cashflowLisaUi` |
| 20 | Assets | New subscriptions (scenario) | Contributions › ISA or general account; VCT, EIS or SEIS; bond top-up; still listed on the account | Moved | `cashflowContributionsUi`, `cashflowVentureCapitalUi`, `cashflowAccountPaymentsUi` |
| 21 | Assets | Investment bond | Assets › Investment bond (`BondForm`) | Same | `cashflowBondsUi` |
| 22 | Assets | Bond withdrawals (scenario) | Bond › Withdrawals in each scenario (`BondWithdrawals`) | Same | `cashflowBondsUi` |
| 23 | Assets | Property | Assets › Property (`PropertyForm`) | Same | `cashflowPropertyUi` |
| 24 | Assets | Property finance costs (interim) | Removed: the interest on the mortgage secured on the property (Liabilities) feeds Section 24; the property's Linked records list the mortgage | Replaced, built in FAT-102 | `cashflowMortgageInterestUi`, `cashflowRentalIncome`, goldens 050, 053–055 |
| 25 | Assets | Property sale (scenario) | Property › Sale in each scenario (`PropertySale`): tax year, price, sale costs | Same; buy a new home is *later* | `cashflowPropertySalesUi` |
| 26 | Liabilities | Student loan | Liabilities › Student loan (`StudentLoanForm`) | Same | `cashflowLiabilitiesUi` |
| 27 | Liabilities | Mortgages, loans and credit | Liabilities › Mortgage (`MortgageForm`) and Loan or credit (`LoanForm`); a mortgage's Changes in each scenario (`LiabilityChanges`) | New, built in FAT-101 | `cashflowDebtsUi`, `cashflowLiabilitiesUi` |
| 28 | Spending | Spending items | Spending (`SpendingPanel`, `SpendingForm`) and Add spending (`AddSpendingPage`) | New, built in FAT-100 | `cashflowSpendingUi` |
| 29 | Protection | Policies | Protection: life cover, family income benefit, critical illness, income protection; lives, cover, term, premium, trust, payout, through a job (FAT-104) | New | `cashflowProtectionUi` |
| 30 | Settings | Case, client and scenario forms | Case and scenario settings (`CaseFormDialog`, `ClientFormDialog`, `ScenarioFormDialog`) | Same | `cashflowCases`, `cashflowClients`, `cashflowScenarios` |
| 31 | Settings | Assumption overrides | Settings (`SettingsPanel`, `OverrideDialog`, `YearGrid`) | Same | `cashflowSettings`, `cashflowYearGrid` |
| 32 | Contributions | — | New contribution types: Contributions › ISA or general account (`AccountPaymentForm`: ISAs, general and cash accounts, from cash or only from surplus) and Bond top-up (`BondTopUpForm`); VCT, EIS and SEIS from FAT-98 | New, built in FAT-103 | `cashflowAccountPaymentsUi`, `cashflowContributionAllowances` |
| 33 | Spending | — | Spending varied by scenario: Spending › Different in a scenario (`SpendingChanges`) | New, built in FAT-100 | `cashflowSpendingUi` |
| 34 | Transfers | — | Plan › Transfers: every transfer in a scenario as a flow or a table, with a guided add that greys out plans it can't go to | New, built in FAT-189 | `cashflowTransfersPageUi` |

## Result

All 28 rows that exist today are in the app with the fields the board lists.
Of the 6 rows the board marks for later, spending and spending by scenario
are built (FAT-100), mortgages and loans (FAT-101) and the property finance
cost replacement (FAT-102), the new contribution types (FAT-103) and
protection (FAT-104). Of the extras the board notes, the
reserve floor (row 16) and buying a new home (row 25) are later stories. The
risk level (rows 7 and 17) arrived in FAT-171; its Monte Carlo spread comes
with the stress tests (Phase 8c). The app
names when each section arrives.
