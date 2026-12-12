# FAT-101: mortgages, loans and credit (Phase 4)

Design: the FactLiabilities board (canvas, FAT-178). The drill-down Liabilities group (DrillAssets) is FAT-110;
repayments shown as "Auto" spending and in the Outflow tab, and the Section 24 feed, are FAT-102.

## Storage

- `liabilities`: one row per mortgage, loan or credit card. `category` mortgage, personal_loan, car_finance,
  credit_card or other; `name`; `balance` and `balance_as_at`; `interest_rate` (the rate now).
  - Mortgages: `secured_on_asset_id` (a property), `repayment_type` (repayment, interest_only, part_and_part),
    `interest_only_part` (part and part), `term_end`, `fixed_until`, `reversion` (base: follow the base rate, with
    `reversion_margin`; set: `reversion_rate`), `monthly_payment` (optional: blank is worked out from the rate and
    term), `overpay_yearly`, `erc_rate`, `offset_asset_id` (a cash account).
  - Loans: `monthly_payment` (required unless a credit card is cleared every month), `term_end` (optional "Ends"),
    `cleared_monthly` (credit cards).
- `liability_ownership`: the borrowers and their shares, as `asset_ownership`. Joint: two rows of 0.5.
- `scenario_events.liability_id`, event type `liability_change`: params `{change, amount, paidFrom, rate}`;
  change pay_off, overpay, remortgage or move_with_home, from a tax year.
- `save_liability(p_id, p_liability, p_owners)`; `clone_case` and `duplicate_scenario` copy them.

## Engine (`packages/core/src/cashflow/liabilities`)

Monthly, summed per tax year (April to March). The balance is taken as the balance on 6 April of the first year.

- Repayment: the payment is the annuity payment on the balance over the months left to the term end, at the
  month's rate (annual rate / 12), recomputed when the rate changes. An entered monthly payment is used until the
  rate first changes.
- Fixed then reversion: the rate now to the month before "Fixed until", then the base rate setting
  (`economic.baseRate`, new) plus the margin, or the set rate. No "Fixed until": the rate now for the whole term.
- Interest only: the interest each month; the balance repaid at the term end. Part and part: the interest-only part
  as interest only, the rest as repayment.
- Offset: interest on the balance less the offset account's balance on 6 April (not below nil); the payment is
  unchanged, so more of it repays capital.
- Overpay a year: spread over the 12 months, shortening the term (payment unchanged). No early repayment charge on
  it (taken to be inside the lender's allowance).
- Loans: the monthly payment until cleared; at "Ends" whatever is left is paid in one sum (car finance balloon,
  PCP). 0% family loans: rate 0. A credit card cleared every month isn't projected. A payment below the interest
  is a warning (the debt grows).
- Scenario changes, at the start of the tax year: pay off (the balance, plus the early repayment charge if inside
  the fixed period), overpay (a sum, the same charge), remortgage (a new rate from then, payment recomputed),
  move with the home (the mortgage isn't repaid when its property is sold).
- Selling the property a mortgage is secured on repays it at the start of that year, with the charge if inside the
  fix, unless the scenario moves it with the home.
- Paid from: cash (the borrowers' cash reserves). "Investments by the draw order" is stored; it's paid from cash
  until Phase 6 builds the draw order, with a warning.
- Who pays: the borrowers by their shares; a borrower who has died is replaced by the surviving client.
- Repayments, final payments, lump sums and charges come out of the borrowers' cash reserves as outgoings
  (`HouseholdYear.debtRepayments`); balances are owed in net worth (the balance sheet's owed).

## Rulings

1. The interim `property_details.annual_finance_costs` (FAT-80) is removed in FAT-102, with the Section 24 feed
   from mortgage interest that replaces it (FAT-102: "replacing the stub"). Removing it here would leave let
   property with no Section 24 relief between the two tickets. Nothing double counts meanwhile: FAT-101's interest
   isn't fed to Section 24.
2. "Remortgage" needs a rate: the change form shows "New rate" when Remortgage is chosen (not on the board).
3. Offset: the board has no field; an optional "Offset savings" select (cash accounts) is in "Overpayments and
   charges", for FAT-101's offset requirement.
4. Credit card minimum payments: the monthly payment entered is what's paid (the minimum or more); no minimum
   formula, so no new settings for it.
5. PCP balloon: no extra field; whatever is left at "Ends" is the final payment.
6. Borrowers are the clients (Ann, Bob or Joint), as on the board.
7. "Secured on" is required for a mortgage; a mortgage needs a property under Assets first. A deleted property
   leaves the mortgage unsecured (set null) and the engine warns.
8. Payments are worked out again only when the rate changes (a product switch), over the months left to the term end;
   overpayments and lump sums keep the payment, so they shorten the term until then.
9. A remortgage inside the fixed period carries the early repayment charge on the whole balance; the base rate default
   is 3.75% (an adviser assumption about the Bank Rate in 2026, to review), overridable like every setting.
10. "Fixed until" is optional (a tracker or variable rate has none; the rate now applies to the end). "After that" is
    used only with a fixed period.
11. The list title is "Mortgage on <property>" as on the board; the lender or name is the panel's title.
12. A loan left without a name takes its type ("Car finance", "Credit card").
13. The drill-down's Money out bar keeps the board's two parts: its "Spending" is all money out, debts included;
    *Outflows by category* splits out "Mortgage and loan repayments". The per-type panels are FAT-110.
14. A borrower who isn't a client (archived, or never a client) is paid for by the clients, with a warning.
