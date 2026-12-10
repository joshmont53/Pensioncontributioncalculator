# Inflow checklist (FAT-99)

Every kind of money coming in that the prototype (`cashflow_modeller_dashboard`) offers, mapped to what the modeller stores, how it's taxed, and the test that proves it. Phase 3j closes when every row has a passing test.

The prototype is a guide to screens and features only: its tax notes aren't relied on. "Golden" means a hand-worked case in `tests/cashflow/golden/`.

| Prototype section | What it covers | Stored as | Treatment in the projection | Tests |
|---|---|---|---|---|
| Earned income | Salary, bonus, benefits in kind | `incomes` `employment` (bonus in `employment_details`) | Non-savings income: income tax and Class 1 NI; salary sacrifice off pay first (FAT-82) | `cashflowProject.test.ts` (types of income), `cashflowNationalInsurance.test.ts`, `cashflowContributions.test.ts`; golden `projection-001` onwards |
| Business income | Sole trader, partnership, company dividends | `self_employment`, `partnership`, `company_dividend` | Trading profit after the trading allowance or expenses: income tax, Class 4 (FAT-75); partnership profit the same; dividends taxed as dividends (FAT-76) | `cashflowProject.test.ts`, `cashflowNationalInsurance.test.ts`, `cashflowDividendIncome.test.ts` |
| Property income | Rent | `rental` with `rental_details`, split by the property's owners | Property income: allowance or expenses, section 24 finance cost credit, rent-a-room (FAT-78 to FAT-80) | `cashflowRentalIncome.test.ts`, `cashflowSection24.test.ts` |
| Investment income | Savings interest, dividends, ISA income, bond gains | Cash accounts, investments, bonds (assets, not `incomes`) | Savings and dividend allowances and rates (FAT-73, FAT-89); ISA income tax-free (FAT-167); bond gains with top-slicing (FAT-95); VCT dividends tax-free (FAT-98) | `cashflowSavingsTax.test.ts`, `cashflowGia.test.ts`, `cashflowBondTaxProjection.test.ts`, `cashflowVentureCapital.test.ts` |
| Pension income | State, DB, annuity, DC drawdown, tax-free cash | `state_pension`, `db_pensions`, `annuities`, `dc_pensions` with scenario withdrawal plans | Non-savings income, no NI; tax-free cash within the Lump Sum Allowance (FAT-63 to FAT-70) | `cashflowStatePension.test.ts`, `cashflowDbPension.test.ts`, `cashflowAnnuity.test.ts`, `cashflowDcWithdrawals.test.ts` |
| Disposals | Selling investments, property, bond withdrawals, LISA, VCT/EIS/SEIS | Scenario events on the asset | Capital, not income: CGT (FAT-91), private residence relief (FAT-90), the LISA charge (FAT-97), relief withdrawn and exemption (FAT-98) | `cashflowCgt.test.ts`, `cashflowPropertySales.test.ts`, `cashflowLisa.test.ts`, `cashflowVentureCapital.test.ts`; golden `projection-075` to `079` |
| Gifts | Money given to the client | `gift_received` | **Capital inflow**: not income, not taxed, paid into the receiver's cash reserve in the year received, shown as its own chart band (FAT-99). Lifetime gifts the client *makes* are FAT-126 | `cashflowCapitalInflows.test.ts`, `cashflowCapitalInflowsUi.test.tsx` |
| Inheritance | Money inherited | `inheritance_received` | **Capital inflow**, as gifts. Any inheritance tax is the estate's to pay before it arrives | `cashflowCapitalInflows.test.ts`; golden `projection-080` |
| Insurance payouts | Life cover, critical illness, individual income protection | `protection_payout` | **Capital inflow**, as gifts. Group income protection paid through payroll is taxable: enter it as *Other taxable income*. Policies themselves are FAT-104 | `cashflowCapitalInflows.test.ts` (covers a shortfall), `cashflowCapitalInflowsUi.test.tsx` (form hint) |
| Other | Anything else | `other_taxable` or `other_tax_free`, chosen by the adviser ("Confirm the tax treatment with the client.") | Taxable: non-savings income, income tax but no NI. Tax-free: income, not taxed | `cashflowProject.test.ts` (other taxable, tax-free income); golden `projection-081` |

## Not yet supported

- **Scottish income tax**: one warning for the case, with the chart, when any client's tax residency is Scotland; the rest of the UK's bands are used meanwhile (FAT-36, Phase 9). Test: `cashflowCapitalInflows.test.ts` ("the Scottish warning").
- **Inflows in the net assets chart**: gifts, inheritances and payouts add to the cash reserve, so they'll show there once the chart exists (FAT-111, Phase 5).
