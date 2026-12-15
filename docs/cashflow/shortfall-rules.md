# Shortfall funding: the rules (FAT-113, for adviser sign-off)

Status: **signed off by the adviser on 14 December 2026**, with every question answered as recommended.

This is how the engine will pay for a year whose spending and tax are more than its income. It covers:

* which plans it draws from, and in what order;
* how much it takes from each;
* the tax on each draw;
* what it never touches;
* what happens when everything runs out.

It follows the decisions on FAT-33 and the boards on page "6. Shortfall funding" of the design canvas.

Every figure named here, such as a rate, an age, a floor or a holding period, is a setting with per-year overrides. None is fixed in code.

The questions that need your answer are at the end, each with a recommendation.

---

## 1. When the engine draws

Each year, before any draw, the engine works out:

1. income, and the tax on it;
2. spending, debt repayments, capital gains tax and the other payments of the year;
3. the scenario's own decisions: planned pension withdrawals, sales, bond withdrawals, transfers and surrenders. These always run first and are never changed by the shortfall rules;
4. what's left of each client's cash reserve.

**The shortfall** is what's still unpaid after the cash reserves. For a couple it's worked out as today: each client's own reserve first, then the partner's, because a couple's cash is pooled.

The engine then draws from the client's plans, in the order the strategy gives, until the shortfall is paid. It stops when the shortfall is paid or nothing drawable is left.

**What a draw pays for:**

* spending, essential and discretionary;
* tax, including the tax the draws themselves cause;
* debt repayments;
* the other payments that already come out of the cash reserve: capital gains tax, the Lifetime ISA charge and adviser fees.

**What a draw doesn't pay for:** contributions the clients choose to make. These include personal pension contributions, ISA subscriptions and VCT, EIS and SEIS subscriptions. The FAT-105 rule stands: they're paid only from what's left, and cut back when nothing is. (Question 1, answered as recommended.)

**When in the year:**

* Draws come off at the start of the year, before growth. That's how planned pension withdrawals and sales are already taken.
* The money drawn doesn't grow that year, and the rest of the plan does.
* Any yield or interest the plan pays that year is worked out on what's left, so the solver repeats the calculation until the figures settle. (Question 2, answered as recommended.)

**Where the money goes:** into the owner's cash reserve, then out to pay the shortfall. For a joint plan it goes into each owner's reserve by their share, as sales already do.

The draws show as Auto lines (§9).

## 2. The strategies

Each strategy is a list of **steps**. A step names a type of plan and, if needed, a **limit** on how much that step takes.

The engine works through the steps in order. Within a step, it takes from each plan of that type in turn (§3), up to the step's limit, until the shortfall is paid. A type of plan can come up in more than one step, each time with a different limit.

"Cash" in the steps means:

* each client's cash reserve above its floor;
* cash accounts above their "Keep at least" amount;
* Premium Bonds.

Cash ISAs count as ISAs, not cash. (Question 3, answered as recommended.)

### Standard order (the default; first called Tax Efficient)

Each year's allowances first, then tax-free money, then taxed money. This gives the least tax each year, not always the least over the whole plan: the Draw order page compares every strategy by what matters most to the clients.

1. Cash above what it keeps.
2. Pension, up to each person's **personal allowance left**.
3. General accounts, up to each person's **CGT annual exempt amount left**.
4. ISAs: stocks and shares ISAs, cash ISAs, and Lifetime ISAs where they can be drawn (§7).
5. The rest of the general accounts.
6. Pension, **within the basic rate band**.
7. Bonds, up to the **5% allowance**.
8. Everything else: first the rest of the bonds, then pension above the basic rate band.

### ISA First

1. Cash above what it keeps.
2. ISAs.
3. General accounts.
4. Bonds, up to the 5% allowance.
5. The rest of the bonds.
6. Pension.

### Pension First

1. Cash above what it keeps.
2. Pension.
3. General accounts.
4. Bonds, up to the 5% allowance.
5. The rest of the bonds.
6. ISAs.

### Preserve Pension

The Standard order with the pension steps moved to the end:

1. Cash above what it keeps.
2. General accounts, up to the CGT exempt amount left.
3. ISAs.
4. The rest of the general accounts.
5. Bonds, up to the 5% allowance.
6. The rest of the bonds.
7. Pension, up to the personal allowance left.
8. Pension, within the basic rate band.
9. The rest of the pension.

### Natural Yield

1. Cash above what it keeps.
2. **Natural income only.** This year's yield from general accounts and ISAs is paid out instead of reinvested, up to what's needed. On a plan already set to pay its yield out, that yield is already income, so this step takes nothing more from it.
3. Then the Standard order from its step 2, for whatever is still short.

(Question 4, answered as recommended.)

### Equalised

This is the Standard order with one difference. At each pension step (2, 6 and 8), the draw is shared between the couple so that their taxable incomes for the year are as even as possible. Each person still draws only from their own pots.

How it's shared:

* The person with the lower taxable income draws first, until the two incomes are level.
* After that they draw equally, each within the step's limit.
* If one person has no pension they can draw, the other draws alone.

For a single client, Equalised is the same as the Standard order.

### Custom

The scenario's own list, plan by plan, from the Draw order page. Each line has:

* a plan;
* a limit (§4);
* optionally, a floor, which overrides the plan's "Keep at least" for this scenario;
* whether it's left out.

A plan can appear more than once, each time with a different limit.

When a scenario switches to Custom, its list starts as a copy of the strategy it had. A new scenario starts with a copy of Base's list. Duplicating a scenario or cloning a case copies its list too.

A scenario using Custom with no list yet (for example when Custom is chosen in Settings) draws in the Standard order, so there is always a full list to reorder. A plan that can be drawn but isn't on the list (added to the case after the list was set) comes at the end, all of it, in the tie-break order (§3), and the Draw order page marks it New. A plan left out is taken off the list; put back, it goes at the end.

### Where the strategy is set

* The strategy is a setting at three levels: adviser default, case and scenario. A scenario uses its own setting if it has one, then the case's, then the adviser default, as every other setting does.
* The custom list belongs to a scenario.

## 3. Ties within a step

When a step has more than one plan, the engine takes them in this order:

1. **The person with the shortfall first.** That's the person whose own cash reserve couldn't pay. If both are short, the one with the larger shortfall goes first.
2. Then the other person's plans.
3. Joint plans come with the first owner who reaches them. The money is shared by ownership (§1).
4. Within one person's plans, **by plan name**, A to Z. If two names are the same, by the date the plan was added.

The engine takes all it can from the first plan, up to the step's limit, before moving to the next. It doesn't take a little from each plan.

## 4. The limits

Each limit is worked out for the person who owns the plan, from what's already happened in the year: their other income, gains and earlier draws.

| Limit | How much the step can take |
| --- | --- |
| All of it | Everything above the plan's floor. |
| Up to the personal allowance left | Taxable pension income up to the person's personal allowance not already used. Their other taxable income is counted first, and the allowance is reduced above the income limit (the taper). The tax-free quarter of an UFPLS doesn't use any allowance, so the gross draw can be larger than the allowance. |
| Within the basic rate band | Taxable pension income until the person's income reaches the top of the basic rate band. Savings and dividend income are stacked on top as usual. |
| Up to the CGT exempt amount | A sale from a general account whose gain uses up the person's annual exempt amount left. The gain is the sale's share of the section 104 pool's cost, as for any sale. A plan with a loss or no gain can be drawn in full in this step. |
| Up to the 5% allowance | A bond withdrawal within each policy's 5% allowance still unused, which isn't taxed now. |
| Natural income only | This year's yield, paid out instead of reinvested. |

Taxable income is worked out on the UK (England, Wales and Northern Ireland) bands. The existing Scottish tax warning still applies.

## 5. The exact tax

For each draw the engine finds the gross amount whose after-tax value pays exactly what's still unpaid. It does this by searching, running the full tax calculation each time. The tax on a draw is the difference between the person's total tax for the year with the draw and without it. That total covers:

* income tax;
* savings and dividend tax;
* capital gains tax;
* the tax on bond gains, with top-slicing relief.

So every knock-on effect is counted: the personal savings allowance moving, the personal allowance taper, and gains pushed into a higher rate.

The result is right to the penny. After funding, income less tax and spending is exactly £0, except in a year where everything has run out.

What each type of plan costs in tax:

* **Pension:** taxable income at the person's rates, with the tax-free part handled as in §6.
* **General account:** capital gains tax on the gain, at the person's rates, after their exempt amount and any losses.
* **Bond:** the gain on a withdrawal above the 5% allowance is a chargeable event gain, taxed on the owner. Onshore bonds get the 20% credit. Top-slicing applies.
* **ISA, cash and Premium Bonds:** no tax.

## 6. Pensions

* Only **defined contribution** pots are drawn. Defined benefit pensions and annuities are income already.
* A pot can be drawn from the tax year the person reaches its access age on 6 April. That's the minimum pension age setting, or the pot's protected age.
* **Crystallised money first.** Money already in drawdown is taken first. All of it is taxable.
* **Then uncrystallised money, as an UFPLS:**
  * A quarter of each draw is tax-free and the rest is taxable.
  * The tax-free part is limited to what's left of the person's Lump Sum Allowance, and once that's used up the whole draw is taxable.
  * If the person can't take an UFPLS because of a protection, the engine crystallises just what's needed and pays the tax-free cash and the taxable income from it in the same year. The tax result is the same.
* **Pots with their own withdrawals:** the scenario's planned withdrawals come first, and automatic draws can add to them. A small-pot lump sum is never added to.
* **MPAA:** a taxable automatic draw triggers the Money Purchase Annual Allowance, exactly as a planned one does. A draw of only tax-free cash doesn't. A pot's warning says so in the year it happens.
* **On death:** a person's pots are no longer drawn in the year they die or after. Inherited pots come in Phase 8.

## 7. Held back from a shortfall

These are never drawn unless the scenario puts a plan back on the Draw order page. Settings › Shortfall funding has a switch for each.

| Held back | Until | Why |
| --- | --- | --- |
| VCT shares | the end of the holding period (setting) | Selling earlier claws back the income tax relief. |
| EIS and SEIS shares | the end of their holding periods (settings) | The same, and the CGT exemption is lost. |
| Lifetime ISA | the Lifetime ISA charge-free age (setting, 60) | Any earlier withdrawal pays the withdrawal charge (setting). |
| Fixed-term cash account | its end date (a new field on the account) | The money is locked in until then. |
| A bond with a surrender planned in this scenario | the surrender | Keeps the plan the adviser chose. The scenario can put it back. |

These are always held back, and the scenario can't put them back:

* property, business interests, cars, art and other assets: their sale is the adviser's decision;
* pensions before their access age;
* a pot or plan of someone who has died.

Cash accounts and the cash reserve also keep their floors:

* **Cash account:** "Keep at least this much here" is a new field on the account, which a scenario can override.
* **Cash reserve:** the floor is the higher of an amount (setting, £0) and a number of months of essential spending (setting, 6). It's worked out each year from that year's essential spending.

## 8. When everything runs out

When no step can take any more:

1. **Cash below its floors.** If "Use cash below its floors before leaving spending unpaid" is on (the default), cash accounts are drawn below their "Keep at least" amounts, then the reserves below their floors, down to £0.
2. **Discretionary spending is left unpaid first**, then essential spending.
3. Tax and debt repayments count as essential. (Question 5, answered as recommended.)

Whatever is unpaid shows in red on the chart, split into discretionary (light red) and essential (dark red), in the hover card and in the year's detail (FAT-195).

Each year is worked out on its own: spending left unpaid in one year doesn't carry into the next.

## 9. What's shown

* Each draw is an **Auto** line on the Income tab (pensions) or the Outflow tab's system-made transactions (sales, withdrawals). Each line names:
  * the step;
  * the limit;
  * the amount;
  * the tax on it;
  * why it came next.
* The year's Summary lists the draws in order, with their totals, as on the How the shortfall was funded board.
* Each plan's panel on Assets & liabilities shows what was drawn and its place in the order.
* The other drill-down cards don't change (FAT-116).

The mortgage payoff option "Paid from: investments by the draw order" uses the same steps. Today it falls back to cash, with a warning; that changes with this work.

## 10. Settings this adds

All of these can be overridden per case, per scenario and per year, like every other setting:

* the default strategy;
* the cash reserve floor: the amount and the months of essential spending;
* "Use cash below its floors before leaving spending unpaid";
* a switch for each "held back" row in §7;
* the VCT, EIS and SEIS holding periods and the Lifetime ISA charge-free age (these already exist).

Their names go into config-keys.md when the engine is built.

---

## Questions (answered as recommended, 14 December 2026)

1. **Should draws pay for contributions the clients choose?** For example, should the engine sell ISA holdings so a personal pension contribution can still be made?
   *Recommendation: no.* Keep the FAT-105 rule: chosen contributions come only from what's left, and a contribution funded by a sale is a Bed and SIPP or ISA the adviser sets up.
2. **When in the year are draws taken?**
   *Recommendation: at the start, before growth.* That's how planned withdrawals and sales are already taken, and it's the cautious choice.
3. **Do cash ISAs and Premium Bonds count as cash or as ISAs?**
   *Recommendation: cash ISAs with ISAs, so their tax-free status is kept for later; Premium Bonds with cash, since they're easy-access and their prizes don't depend on being kept.*
4. **Natural Yield: what happens when the yield isn't enough?**
   *Recommendation: fall back to the Standard order*, rather than leaving spending unpaid.
5. **Do tax and debt repayments count as essential when spending is left unpaid?**
   *Recommendation: yes.* They can't be skipped, so they're paid before any essential spending is left unpaid.
6. **Order within the cash step.**
   *Recommendation: the agreed tie-break, person then plan name, with the cash reserve before cash accounts.* The alternative is the lowest interest rate first.
7. **Bonds above the 5% allowance: partial withdrawal across all segments, or full surrender of whole segments?** The two can give different gains.
   *Recommendation: partial withdrawal across all segments for now*, with full segment surrender left to the adviser as a planned withdrawal.

## Sign-off

| | |
| --- | --- |
| Signed off by | Adviser |
| Date | 14 December 2026 |
| Answers to the questions | All seven as recommended |

## Changes after sign-off

Agreed with the adviser on 14 December 2026, after testing:

* **Tax Efficient is renamed the Standard order.** It's the least tax each year, not always over the whole plan. The Draw order page ranks every strategy by what matters most: savings lasting longest, least tax over the plan, or most left to pass on.
* **Custom always has a full list** (§2, Custom): with no list yet it is the Standard order, and plans added since go at the end, marked New. Before, Custom with no list drew only the cash reserves.
