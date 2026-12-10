# Lifetime ISA (FAT-97): design

Date: 10 Dec 2026. Phase 3j (FAT-30). Builds on the stocks and shares ISA (FAT-167).

## Why

Advisers need to model a client saving into a Lifetime ISA:
- the 25% government bonus on what they pay in;
- the cost of taking money out for something that doesn't qualify.

The figures must be right and each one explained, like the rest of the engine. FAT-97's ticket says it's done when unit tests cover the bonus cap, and qualifying against non-qualifying withdrawals.

## Goals

- A LISA is a third kind of investment account, next to the GIA and the stocks and shares ISA. Like an ISA, it has:
  - one owner;
  - no base cost;
  - tax-free growth and yield;
  - nothing taxed when it's sold;
  - passing on at death, in the year of death.
- The adviser enters what the client pays in through the **existing contributions**, now able to link to a LISA as well as a pension pot. This is the start of the general mechanism that Phase 4 (FAT-103) extends to ISAs and GIAs. A note on FAT-103 says so.
- The government bonus is 25% of what's paid in, on no more than £4,000 a year. Payments are only allowed in years when the client is old enough (see the age rules below).
- **Withdrawals** use the existing scenario sale, with a reason added. They're free of charge from 60, for a first home, or for terminal illness. Any other withdrawal has 25% of the amount taken off.
- Every rate, limit and age comes from settings, with per-year overrides.

## Non-goals

- **The £20,000 overall ISA limit check.** That's in Phase 4 (FAT-103), which will count LISA payments towards it.
- **Contributions to stocks and shares ISAs and GIAs.** Also Phase 4, building on this work.
- **Checking first-home conditions:** the 12 months since opening, the £450,000 price cap, and whether it's really the client's first home. The adviser's reason is trusted, and the form shows the conditions as a reminder.
- **Buying the home itself.** The money goes to the cash reserve; a property is added separately.
- **Transferring a LISA to a spouse on death** (the additional permitted subscription). It isn't modelled, the same as for ISAs.
- **The opening date, and the rule that you must open a LISA before 40.** There's no opening-date field, and an existing LISA is taken as validly opened.

## Approaches considered

1. **Widen the existing contributions so they can link to a LISA. (Chosen.)** It uses the same form, escalation and start and end years as pension contributions, and Phase 4 extends it rather than replacing it. The cost is a database change to `contributions`.
2. **A "pays in £X a year" field on the LISA itself.** Quicker, but it would be a stopgap field that Phase 4 has to migrate and remove, like `annual_finance_costs`. Rejected.

## Design

### Data
- **Investments:**
  - `investment_details.wrapper` can now be `'lisa'`;
  - a new asset type `'lisa'`;
  - the ISA's one-owner rule extends to a LISA;
  - the base cost is saved as 0.
- **Contributions:**
  - **New method `personal_no_relief`:** money the client pays from their own net income, with no tax relief. For now it's only allowed into a LISA (Phase 4 widens it).
  - **`asset_id`:** the foreign key to `dc_pension_details` is replaced by one to `assets`. A rule in the database then checks that pension methods link to a DC pension, `personal_no_relief` links to a LISA, and Gift Aid has no asset.
  - **Who owns it:** the contribution's person must be the LISA's owner.
  - No employer, and no percentage of salary: it's an amount, monthly, yearly or one-off. It can escalate, with optional start and end years.
- **Sales:** a new optional parameter `reason`, only for a LISA. It can be `first_home`, `terminal_illness` or `other`, and defaults to `other`.

### Settings
These already exist in the tax tables:
- `isa.lifetimeLimit` (£4,000);
- `isa.lifetimeBonusRate` (25%);
- `isa.lifetimeWithdrawalCharge` (25%).

New settings, my call: the ages are statutory too, and nothing is to be hard-coded:
- `isa.lifetimeMinContributionAge` (18);
- `isa.lifetimeMaxContributionAge` (50);
- `isa.lifetimeChargeFreeAge` (60).

### Engine, each year

1. **Payments in.** The client's payments count only in years when they're 18 or over and under 50 on 6 April (my call: the age-on-6-April convention used everywhere else). They're capped at the limit. Anything over the limit, or paid outside the ages, isn't paid in: it stays in the client's net income, and a warning says so.
2. **Cash.** What's paid in comes out of the client's net income before the surplus goes to the cash reserve, the same as relief at source and Gift Aid today.
3. **Bonus.** The bonus is the rate × what's paid in. It's added to the LISA and isn't income.
4. **Timing.** Payments and the bonus go in at the end of the year, with no growth that year. This is the engine's convention for flows (my call; pension pots don't take contributions yet).
5. **Sales.** These stay at the start of the year, as now. The charge is taken when **all** of these are true:
   - the owner is under 60 on 6 April;
   - the reason is `other`;
   - the owner isn't dying in that year.

   The charge is the rate × the amount withdrawn, so the owner's cash reserve gets the amount less the charge.
6. **How the charge is shown.** It is **not** income tax. It appears on the sale row, the LISA's card, and as a "LISA withdrawal charge" line in the year's figures. It's included in the household's total tax and charges for the year (my call; it's money lost to HMRC). Please check this one.
7. **Death.** The LISA passes on with no charge, in the year of death.

### Screens

- **Investment form.** The account type gains "Lifetime ISA". The rules are the same as for an ISA: no base cost, one owner.
- **Assets list.** The row shows a *LISA* badge.
- **Contributions panel.** "Add contribution" can pick a LISA. Choosing one sets the method to "Personal (no tax relief)", hides the employer and salary-percentage fields, and the note says "The government adds a 25% bonus, on up to £4,000 a year, until age 50."
- **Sale form for a LISA.** It adds *Reason*: first home, terminal illness, or other. It also has a note:
  - from 60 the reason doesn't matter;
  - otherwise "other" loses 25%;
  - a first home must cost £450,000 or less, and the account must have been open 12 months.
- **Year drill-down.** The LISA card shows:
  - start of year;
  - sales, each with its charge if any;
  - growth and charges;
  - paid in;
  - government bonus;
  - end of year.

  The *Income detail* tab shows a "LISA withdrawal" row in the capital section, with a *Tax-free* or *25% charge* pill. The tax card has a "LISA withdrawal charge" line when there is one.

### Tests

- **Unit tests:**
  - the bonus cap, at, below and above £4,000;
  - the ages: 17, 18, 49 and 50 on 6 April;
  - first home, terminal illness and other before 60, and other at 60;
  - death in the year;
  - escalation pushing payments over the cap.
- **Golden cases**, awaiting adviser sign-off at FAT-99:
  - a 30-year-old paying £4,000 a year for 3 years;
  - a withdrawal of £10,000 at 45 for "other" (£2,500 charge);
  - the same at 60 (no charge).
- **SQL tests:** the wrapper, one owner, the contribution link rules and `clone_case`.
- **UI tests:** the form, the contributions panel and the drill-down.

## Left to the builder

- Exact wording of the notes and pills.
- Where the "LISA withdrawal charge" sits in the chart's stacking. It goes with tax.
- How the reason shows in the sale summary: e.g. "Withdraw £10,000 in 2035/36 (first home)".
