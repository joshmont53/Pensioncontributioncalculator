# FAT-99: capital inflows, the Scottish warning and Phase 3j sign-off

Approved by the adviser on 10 Dec 2026.

## Intent
Gifts, inheritances and protection payouts are money coming in, but they're capital, not income. They should be visible on the cash flow chart and add to the asset position, without inflating gross income, net income or the effective tax rate. Anything else gets a tax treatment the adviser chooses. Scottish clients get one clear warning, because Scottish income tax isn't calculated yet. The phase closes with a checklist and golden cases signed off.

## Decisions (the adviser's)
- **Both views:** these inflows appear on the cash flow chart, as their own band stacked on net income (like asset sales), and they go into the receiving client's cash reserve, so the asset position rises.
- **Capital inflows:** `gift_received`, `inheritance_received` and a new `protection_payout`.
  - They're untaxed and are never part of gross or net income.
  - They're paid into the client's cash reserve in the year they're received, and can fund that year's shortfall.
- **"User-chosen treatment":** this is the existing `other_tax_free` (tax-free income) and `other_taxable` (taxed as non-savings income, no National Insurance). Both stay income.
  - The form tells the adviser to confirm the treatment with the client.
  - Group income protection paid through payroll is taxable, so the payout hint points it to "Other taxable income". (The prototype's "all income protection is tax-free" is wrong.)
- **Scottish warning:** one projection warning when any client's tax residency is Scotland, shown with the chart, as well as the per-year notes.
- **Checklist:** `docs/cashflow/inflow-checklist.md` maps each of the prototype's inflow sections to our treatment and the test that proves it.
- **Golden cases:** add an inheritance case and a taxable "other" case; sign-off covers 075 to 081.
- **FAT-111 (net assets chart, Phase 5):** add a note so these inflows show there.

## Approaches considered
- **A, chosen:** capital inflows are kept out of income, shown on the chart and paid into the reserve.
- **B:** keep them as income. Rejected, because a large inheritance would inflate gross income and the effective tax rate.

## Non-goals
- Protection policies, premiums and generated payouts (FAT-104).
- IHT on gifts made by the client (FAT-126).
- A net assets chart (FAT-111).
- Scottish income tax (Phase 9, FAT-36).

## Left to the builder
- Field and line names.
- The chart colour, chosen from the palette.
- Record keeping: a new `HouseholdYear.capitalInflows` source in the cash check.
