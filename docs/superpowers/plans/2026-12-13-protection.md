# FAT-104: protection policies and generated premiums

Boards: *Protection* (the page: Cards, Table and Timeline views, "If something happened this year") and
*FactProtection* (the side panel: life cover, family income benefit, critical illness, income protection).
Payouts are Phase 8; this story stores the policies and pays their premiums.

## Scope

1. **Data**: `protection_policies` (one row per policy) and `policy_lives` (who it covers), written together by
   `save_protection_policy`; `scenario_events` type `protection_change` with `policy_id` (life cover's *Changes in each
   scenario*: stop paying from, or take out from, a tax year). `clone_case` and `duplicate_scenario` copy them.
2. **Engine** (`protection/premiums.ts`, pure): each policy's premium in a tax year. The projection pays them from the
   payers' cash reserves as outgoings (`household.protectionPremiums`, part of `outgoings`), with an audit line per
   policy and `ProjectionYear.protection` (each policy's premium and whether it's in force).
3. **Protection page** as the Protection board: Cards, Table (with *Premiums, total*) and Timeline views; *Add policy*
   and each card open the FactProtection side panel. "If something happened this year" names Phase 8.
4. **Premiums as Auto outgoings**: the Spending page's Visual adds "Insurance premiums *" beside "Debt repayment *",
   with "* From the Liabilities and Protection tabs." (outside the spending totals, as debts in FAT-102); the
   drill-down's *Outflows by category* adds *Insurance premiums*. The Outflow tab's itemised list is FAT-105.

## Rulings

1. **Joint lives** are the first two clients, as *Joint* is elsewhere. A joint policy's premium is paid half each.
2. **Titles** are made from the policy, as the board's rows: "Bob’s mortgage life cover" (decreasing, falls with the
   mortgage), "Bob’s life cover", "Joint life cover, first death", "Ann’s family income benefit", "Ann’s critical
   illness cover", "Critical illness, first claim" (joint), "Ann’s income protection". There's no name field (none on the board).
3. **Premiums are worked out monthly**: the premium is paid for each month the policy is in force in the tax year; an
   annual premium counts a twelfth each month.
4. **In force** from *Started* (life cover; blank, or before the case, is already in force; the other types have no
   start on the board, so they're in force from the start) to *Ends* (life and critical illness; whole of life has
   none), *Paid until* (family income benefit), or the age (income protection), the month before. A scenario's
   *Take out from* starts it on 6 April of that year; *Stop paying from* ends it on 6 April of that year.
5. **Deaths**: premiums are paid in the year of the death (the year's whole: the model has no month of death) and
   stop after it: a single life's on their death, joint first death on the first death, joint second death on the
   second. A joint policy after one death is paid by the survivor (first claim, critical illness: it ends, as joint
   first death).
6. **Premium basis**: *Guaranteed* stays as entered; *Reviewable* stays as entered (the provider may change it; the
   model can't know how); *Indexed* rises each year with RPI (the `economic.rpi` setting), from the year after the case
   starts.
7. **Income protection's term**: the board has *Age* only when the benefit stops at an age. With a 1- or 2-year
   benefit period the same field asks *Policy ends at age*, so premiums still stop: both are the age the policy ends.
   *Benefit increases* "A set rate" adds a *Rate* field (not on the board).
8. **Through a job** (the story, not on the board): every type can be linked to an employment income ("Through a
   job", optional, in the Premium section). Its premiums are paid only in years the job pays, as pension
   contributions through a job. Life cover through a job can be a salary multiple (a *Times salary* field beside
   *Cover*, which becomes optional), for death in service and relevant life cover; payouts use it in Phase 8.
9. **Payout destination and trust** (life: in trust, payout to; family income benefit: in trust) are stored for
   Phase 8, as are critical illness's children's cover and income protection's waiting period and definition.
10. **Claims to test** (critical illness) and the page's "If something happened this year" are stress tests on the
    payouts: Phase 8. The panel shows the board's *Claims to test, in each scenario* card and note, its *Add claim*
    greyed, with "Claims arrive in Phase 8, with the payouts."; the page's section says "Arrives in Phase 8, with the
    payouts."
11. **Changes in each scenario** are on life cover only, as on the board.
12. **Falls in line with the mortgage** picks one of the case's mortgages when there's more than one (the first by
    default); *A set rate* stores the rate. Both only shape the payout (Phase 8).
13. **The timeline** runs from the case's first tax year for 20 years, as the board; a policy with no end runs to the
    edge. Height: a lump sum against the largest lump sum (at least 15%); an income (family income benefit, income
    protection) can't be set against a lump sum, so it's drawn at the board's 60%. Family income benefit takes life
    cover's colour (the board's legend has three). "Gap: no life cover on {name} at any point." for each client with no life
    cover or family income benefit on them.
14. **Cards** is the FactProtection board's *Policies* list (as Spending's and Assets' Cards are their facts boards'
    lists); Table and Timeline are the Protection board's. The Protection board's inline form is the FactProtection
    side panel.
15. **No summary tiles**: the story asks for them "as in the prototype", but neither board has any, so the page has
    none; the warnings are the board's trust badges and the timeline's gap notes. Premiums total in the *Policies*
    header and the table's *Premiums, total*.
16. **No Archive**: a policy can be deleted (with its changes) but not archived, as liabilities; the board's Archive
    button is left out.
17. **Defaults** for a new policy: level term; falls with the mortgage (the only one chosen); monthly, guaranteed; in
    trust; payout clears the mortgage when the case has one, else the survivor’s cash; 13 weeks; benefit to an age;
    level increases; own occupation on; no children's cover.
