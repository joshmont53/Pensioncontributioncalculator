# FAT-178: design of the remaining cash flow modeller, mapped to Jira

**Status:** designs approved by the adviser on 2026-12-11. No code yet.
**Design canvas:** https://claude.ai/artifact/Ly79d9NVP3PWRGqwQDUEMj. Each section below names its boards (files under `project/`).
**Follows:** [FAT-148 UI foundations](../../cashflow/ui.md) and the FAT-16 plan. The figures on the boards are made up to show the layout. Every real figure comes from the engine.

## Intent

Phases 0 to 3k built the engine, which is right and signed off. The screens on top of it feel clunky. Before Phase 4 adds many more screens, FAT-178 designed everything that's left, so:

- each later phase builds its screens to an agreed design, not a guess;
- the screens already built are brought into line once;
- nothing the app does today is lost.

## Goals

- One look and one set of patterns across facts, plans, the cash flow page and the drill-down.
- Three ways to see every tab: Cards, Table and Visual.
- Goals that check the plan in each scenario and give a verdict.
- Stress tests and Monte Carlo.
- A year drill-down that keeps the prototype's detail and its full tax working.
- AI features (later).

## Non-goals

- No calculation changes come from this design. Each phase's engine work stays as already planned and signed off.
- No CRM.
- No DB to DC transfers. They stay out of scope, as in FAT-168.

## Anti-goals

- Losing any field or option the app has today. The coverage board `FactCoverage` is the checklist.
- Goals that change the inputs. Goals only check the plan.
- The AI changing anything without the adviser accepting a preview.
- Treating figures from the prototype, or from these mockups, as calculations.

## Decisions (agreed in the spike; don't reopen)

**Goals**
- Goals belong to the case. Each scenario gets its own verdict.
- Priorities are Essential, Important and Nice to have.
- There are five types: income in retirement, a one-off spend, help someone, leave an estate, and stay safe.
- The verdicts are Fully met, Just met, Met late or smaller, Met until…, Not met and Unachievable. The thresholds are settings.
- Each goal also shows how many stress tests it passes (x of 5) and a Monte Carlo %.

**Stress tests and Monte Carlo**
- The stress tests are shocks switched on over any scenario: markets fall, high inflation, early death, long-term care and rates rise.
  - Long-term care is a full shock: who, the cost, its own inflation, how long, and optionally selling the home.
  - A shocked scenario can be saved as a scenario.
- Monte Carlo runs on demand, about 1,000 runs (a setting).
  - Returns come from a risk level of 1 to 7 on each plan.
  - The table of risk levels is in Settings, with per-year overrides.
  - The client's attitude to risk is recorded, and plans above it are flagged.

**Views**
- Every tab has a Cards, Table and Visual switch, remembered per adviser per tab.
- The defaults come later from the FAT-162 questionnaire.

**Facts pages**
- Each facts page lists its records, grouped.
- "Add" opens a side panel with a choice of type, then the form. Advanced fields sit under "More detail".
- What happens to a record in each scenario (sales, withdrawals, choices) sits on the saved record, with tabs for the scenarios.
- "Import from a fact-find" is on every facts page.

**Adding assets and spending**
- Assets and spending get full add pages in four steps:
  1. What it is
  2. Details
  3. In each scenario / Over time and scenarios
  4. Check and save
- There is a live preview on the right.
- The asset page offers 23 specific products, including new ones: business, car, art, and Premium Bonds as tax-free.
- The spending page offers 16 quick starts.

**Contributions: all money going in**
- These are all on one page:
  - pensions
  - ISAs, general accounts and cash
  - Lifetime ISAs
  - VCT, EIS and SEIS
  - bond top-ups
  - Gift Aid
- Pension contributions are the same in every scenario. The other payments say which scenarios they're in; ticking several saves a copy for each.
- Payments can be "paid from cash" or "only from surplus income".
- Each account lists what's paid into it and links back.
- This replaces "new subscriptions" under each investment.

**Transfers**
- Transfers are a facts page, but one scenario at a time: "Transfers in Base".
- The page follows the scenario open in the sidebar. Each transfer has "Copy to another scenario".
- Adding a transfer:
  - pick From, then To;
  - plans it can't go to are greyed out, with the reason;
  - the type of transfer is named;
  - only that type's options are shown;
  - a "What happens" box summarises the effect.
- Each plan's record still lists its own transfers.

**Spending**
- Spending stays a fact.
- A scenario can change it: a different amount, start later, stop earlier, or leave it out.

**Year drill-down**
- The Summary has allowance "wheels" for each person.
- The Income detail keeps the built tax band chart in full, with "Show working" and "Open full working" on the tax, relief and shortfall cards.
- Assets and liabilities are grouped by type: pensions, bonds, ISAs, general accounts and tax-advantaged shares, cash, property, other assets, and liabilities.
  - Each type has its own panel, in the style of the pension and bond panels.
  - Dashed panels show types the client doesn't have.
- Deaths are shown in the year they happen.

**Two modes**
- The adviser workspace is the product.
- Presentation mode (the client view) is for meetings, with a "What if?" box that only makes temporary changes.

**AI**
- A chat assistant, bottom right:
  - history per case;
  - a preview showing goal verdicts before and after;
  - undo;
  - every action logged.
- Explain this number.
- Plain-English summaries.
- Data checks.
- Fact-find import.
- The comparison narrative.

**Revisit before building**
- The adviser will redesign the PDF reports, Presentation mode and the chat assistant after the main build.
- Their boards are a starting point, not a sign-off.

## Approaches considered (for the order of work)

1. **Restyle everything at the end (Phase 10).**
   - Cheapest now.
   - But phases 4 to 8 would build about 20 screens in the old style, to be rebuilt later.
   - It also contradicts FAT-148's own rule, "later screens follow these patterns instead of being reworked at the end".
2. **Restyle now, in one go, before Phase 4.**
   - Builds the shared patterns and moves the screens already built onto them.
   - Each later phase then builds its screens straight to the design.
   - Costs one story up front.
3. **Restyle each built screen as its phase touches it.**
   - The look would stay mixed for months.
   - Untouched screens (People, Income, the drill-down Summary) might never be done.

**Recommended: 2.** It's a new story, Phase 3z (below), before Phase 4. Features that need engine work stay in their phases.

## Mapping to Jira

Key:
- **New** means a ticket to create.
- **Update** means the existing ticket's description gains the design reference.

### Phase 3z (FAT-179, before FAT-31): UI refresh of built screens

The work in this story:
- The shared pieces:
  - the view switch, remembered per adviser per tab;
  - the facts page layout with its side panel;
  - the four-step add page with a preview;
  - scenario tabs on a record;
  - the "More detail" sections.
- The sidebar: Plan, then Facts (People, Income, Pensions, Contributions, Spending, Assets, Transfers, Liabilities, Protection). Boards: `Sidebar`.
- Moving the built facts screens onto the new layout, keeping every field (`FactCoverage`):
  - People, Income, Pensions and Contributions;
  - Assets as built so far: cash, investments, bonds and property, plus their sales, withdrawals and subscription lots.
  - Boards: `FactPeople`, `FactIncome`, `FactPensions`, `FactContributions`, `FactAssets`.
- The Contributions page as the single home for money going in. Today's investment "new subscriptions" move there with an "In which scenarios" choice. The ISA allowance checks stay in FAT-103.
- A Transfers page under Facts, one scenario at a time. It uses the FAT-168 engine as it is. Board: `Transfers`.
- The built drill-down tabs restyled:
  - Summary wheels;
  - Income detail: the tax band chart and "Show working";
  - Assets: the pension and bond panels and the type groups for what exists.
  - Boards: `DrillTabs`, `DrillSummary`, `DrillIncome`, `DrillAssets`.
- The cash flow page layout and Cards, Table and Visual views on the facts tabs (`CashFlow`, `Views`).
- **Done when:**
  - the coverage board's 34 rows are all checked in the app;
  - all tests and golden cases pass unchanged;
  - the adviser has signed off each screen against its board.

Suggested subtasks, one per bullet above.

### Phase 4 (FAT-31): Outgoings and liabilities

| Ticket | Design |
|---|---|
| FAT-100 Spending records (update) | `AddSpending` (four steps, 16 quick starts, chart preview); `Spending` (three views); `FactSpending`. Adds the scenario differences (amount, later start, earlier stop, left out). |
| FAT-101, FAT-102 Liabilities (update) | `FactLiabilities`; the drill-down liabilities group in `DrillAssets` (repayment, student loan, interest-only or equity release, personal loan or car finance). |
| FAT-103 Contributions and allowance checks (update) | `FactContributions` new types: ISA or general account, VCT/EIS/SEIS, bond top-up. "In which scenarios"; "paid from cash" or "only from surplus income"; ISA allowance note. Allowance wheels in `DrillSummary`. |
| FAT-104 Protection (update) | `Protection` (cards, table, timeline) and `FactProtection`. |
| FAT-105 Outflow tab (update) | `DrillOutflow` (table, cards, visual); spending and shortfall lines on `CashFlow`. |

### Phase 5 (FAT-32): Assets, balance sheet and surpluses

| Ticket | Design |
|---|---|
| FAT-107 Asset records (update) | `AddAsset`: 23 products. New types: business (business relief), car, art and collectables, other. Premium Bonds as tax-free. A sale of an "other" asset in each scenario. Paying in links to Contributions. |
| FAT-110 Assets tab (update) | `DrillAssets` in full: every type group, in all three views, with subtotals. |
| FAT-111 Net assets chart (update) | The assets view on `CashFlow`; the net worth effect in the `AddAsset` preview. |
| FAT-171 Risk profile (moved from FAT-140 to Phase 5) | A risk level 1 to 7 on each plan, the client's attitude to risk, and plans above it flagged (`Assets`, `AddAsset`). Settings table of risk levels. |

### Phase 6 (FAT-33): Shortfall funding

| Ticket | Design |
|---|---|
| FAT-113 Draw order (update) | The draw order shown on each asset (the `AddAsset` preview, `DrillAssets`). The cash reserve floor ("keep at least") on cash accounts. |
| FAT-116 Funding display (update) | The shortfall line on `CashFlow`; "Show working" on the shortfall card in `DrillIncome`. |
| FAT-142 Surplus order (keep in FAT-140) | Linked to "only from surplus income" on Contributions. |

### Phase 7 (FAT-34): Scenarios and comparison

| Ticket | Design |
|---|---|
| FAT-120 Scenario editor (update) | Scenario tabs on each record; Transfers one scenario at a time; "Copy to another scenario". |
| FAT-121 Comparison view (update) | `Compare`. |
| **FAT-180 Phase 7b: Goals and verdicts** | `Goals` (table, cards, timeline): the five types, priorities, the verdict scale and thresholds in Settings, a verdict for each scenario, and the dots in the sidebar. Robustness columns are filled in once Phase 8c exists. Estate goals give their verdict after Phase 8. |

### Phase 8 (FAT-35): Death, estates and IHT

| Ticket | Design |
|---|---|
| FAT-126 Gifts (update) | Gifts in `AddSpending`: the seven-year clock, regular gifts from surplus income, and the annual exemption. |
| FAT-127 Inheritance tab (update) | `DrillInheritance`; the IHT line on `CashFlow`. |
| FAT-169 Trusts (8b) | No new design; it uses the facts page layout. |
| **FAT-181 Phase 8c: Stress tests and Monte Carlo** | `StressTests`: the five shocks (care in full), saving a shock as a scenario, and Monte Carlo from the risk levels. It fills in goal robustness. It needs Phase 8 for early death. |

### Phase 9 (FAT-36): Scottish income tax

FAT-131 (update): the Scottish bands in the `DrillIncome` tax band chart and in `DrillRates`.

### Phase 10 (FAT-37): Hardening and polish

| Ticket | Design |
|---|---|
| FAT-135 PDF (update) | `Pdf` is a starting point. **Redesign with the adviser first.** |
| FAT-133 Presets | No new design. |
| FAT-162 Views questionnaire (keep in FAT-140) | It sets the default view for each tab (`Views`). The switch itself comes in Phase 3z. |

### After the main build (new stories under FAT-16)

- **Phase 11 (FAT-182), Presentation mode (the client view):** `Presentation`. Redesign with the adviser first.
- **Phase 12 (FAT-183), AI features:**
  - `Assistant`: the chat assistant;
  - `AIExtras`: explain this number, summaries, data checks, fact-find import and the comparison narrative.
  - Redesign the assistant with the adviser first. See `docs/AI-INTEGRATIONS.md`. FAT-144 (automatic government updates) sits with it.

## Left to the builder

- Component names and where the shared pieces live (`src/app/kit`).
- How a remembered view is stored for each adviser and tab.
- How "In which scenarios" saves the copies, within the scenario rules in data-model.md.
- The empty, loading and error states the boards don't show.

## Calls made in the spike that the adviser should know

These were approved with the designs, but are new behaviour:
- spending differences by scenario;
- "only from surplus income" payments;
- a sale of an "other" asset in a scenario;
- Premium Bonds as tax-free;
- business, car and art as asset types.
