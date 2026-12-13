# FAT-103: contributions with the ISA and pension annual allowance checks

Phase 4 (FAT-31). Boards: FactContributions, DrillSummary (allowance wheels), DrillAssets (ISA allowance panel),
FactPeople (pension allowances before the case). Written 12 December 2026.

## Scope

1. **Pension annual allowance** (engine, `contributions/annualAllowance.ts`, pure):
   - pension input: the year's gross contributions into a person's DC pots (employee, employer and salary
     sacrifice; relief at source grossed up; Bed and SIPP);
   - taper: threshold income over `pensions.taperThresholdIncome` and adjusted income over
     `pensions.taperAdjustedIncome`: £1 less for each £2 over, down to `pensions.taperMinimumAllowance`;
   - carry forward: unused allowance from the 3 previous tax years, oldest first, after this year's allowance, only
     from years the person was a member of a registered pension scheme;
   - MPAA: once it applies (FAT-70), DC input over `pensions.moneyPurchaseAnnualAllowance` is excess, with no carry
     forward against it;
   - the annual allowance charge on any excess, at the person's rates as the top slice of their income (FA 2004 s227),
     paid by the person from cash, with a warning.
2. **Carry forward before the case**: each person's unused annual allowance for the 3 tax years before the case, on
   their profile (People › Pension allowances before the case).
3. **Payments into ISAs, general accounts, cash accounts and bonds** (FactContributions board): new contribution
   types *ISA or general account* and *Bond top-up*, saved like VCT, EIS and SEIS subscriptions (FAT-179): a copy per
   scenario ticked under *In which scenarios*.
   - *Paid from*: cash each year, or only from surplus income (up to the amount).
   - The ISA allowance: payments into ISAs, Lifetime ISA payments and Bed and ISA share `isa.annualLimit`; a cash ISA
     also has `isa.cashLimitUnder65` under 65 from its first year. Anything over stays in cash, with a warning.
   - A bond top-up is a new premium with its own segments and its own 5% allowance from that year.
   - Each account on Assets lists what's paid into it, linking back here (the *Paying in* sub-card).
4. **Gauges**: the drill-down Summary's allowance wheels add *Pension annual allowance* (or *Pension (MPAA)*) and
   *Lump sum allowance*; the CGT ring's detail shows losses used and carried forward. The DrillAssets board's *ISA
   allowance this year* panel goes on the Assets & liabilities tab.

## Rulings

1. **Defined benefit accrual isn't pension input.** The model has no active DB accrual (a DB record is a pension to
   come), so DB input is 0; a note says so when a person has a DB scheme not yet in payment.
2. **Membership in projected years**: a person is a member of a registered pension scheme in a year if they hold a DC
   pension or a DB scheme in the case. Before the case, an unused amount entered for a year means they were a member
   then (blank: none to carry forward). This is the ticket's "scheme-membership flag".
3. **Threshold income** = net income − gross relief at source contributions + salary sacrifice (FA 2004 s228ZA);
   **adjusted income** = net income + net pay contributions + employer contributions, salary sacrifice included
   (s228ZB). Net income is adjusted net income plus the gross relief at source contributions and Gift Aid.
4. **The charge** is worked out on the main rates, as the top slice of taxable income above everything else, using
   the bands left after it (the extended basic rate band included). Scheme pays isn't modelled: the person pays it
   from their cash reserve.
5. **MPAA and carry forward**: when the MPAA applies and DC input is over it, the alternative annual allowance
   (allowance − MPAA) is used for the rest, and what's unused of it is carried forward; otherwise as usual.
6. **Payments into accounts are made at the end of the tax year**, as Lifetime ISA payments are: they don't grow in
   the year they're paid. A general account's base cost rises by the payment.
7. **Surplus only** pays the lesser of the amount and what's left of the payer's surplus after everything else,
   including their other payments that year (in the order entered).
8. **Joint accounts**: a payment into a joint general or cash account is paid by its owners in their shares. An ISA has
   one owner, so a payment into it is that owner's.
9. **Over the ISA allowance**: the excess stays in cash (it isn't paid in), with a warning. The order within the
   allowance is: Bed and ISA (start of year), Lifetime ISA payments, then ISA payments in the order entered.
10. **Bond top-ups** are paid from cash on 6 April (no *Paid from* choice, as on the board), by the bond's owners in
    their shares. Each is a new premium with its own segments.
11. **The CGT gauge** always shows, with "No gains this year" in a year with no disposals.
12. **Unused annual allowance before the case** is entered on the person (People form, *Brought forward from before*,
    which the board doesn't show): three amounts, one per tax year before the case. A blank year means they weren't a
    member then, so there's nothing to carry.
13. **A new account or bond in this scenario**: "A new account in this scenario…" (or "A new bond…") opens Add asset
    with *new in this scenario* ticked and comes back to the form. A payment into a plan made in a scenario can only be
    in that scenario: the other scenario switches are off, with a note. The database checks this as well.
14. **Payment frequencies** are Monthly, Each year and One-off; increases are None, CPI, Earnings and Fixed rate. A
    one-off has no last year and no increase.
15. **The cash ISA limit** (`isa.cashLimitUnder65`) applies to someone under 65 on 6 April of the tax year.
16. **Bond top-ups don't rise**: each is the premium entered, one-off or each year to the last year.
17. **A joint account's payer** is stored as no person (`person_id` null); its owners pay in their shares (ruling 8).
18. **A bond top-up** buys 20 segments unless changed.
19. **Rows** read "Into {plan name}" and are grouped by who pays, with a *Joint* group after the people.
20. **The side menu's Contributions count** is the page's rows: each payment, top-up or VCT, EIS or SEIS subscription
    counts once however many scenarios it is in.
21. **The year's surplus or shortfall** shows *Payments into accounts* and *Bond top-ups* as their own rows, apart
    from *Pension contributions paid*.
22. **The pension ring with nothing to test** (no pension, or nothing paid in and nothing carried forward) shows the
    standard allowance, with "Nothing paid in".
