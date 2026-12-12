# FAT-190: the year drill-down restyle

Boards: `DrillTabs`, `DrillSummary`, `DrillIncome`, `DrillAssets` (canvas a1b3132d).

**Done when:**
- every figure shown today is still shown;
- tests and golden cases are unchanged in what they check;
- adviser sign-off.

## Decisions

1. **Split.** YearDrillDown.tsx (1,310 lines) becomes the header and tabs. Each tab gets its own file under `components/drilldown/`:
   - `parts.tsx`: card, row, avatar, tile, ring and bar;
   - `SummaryTab.tsx`, `IncomeTab.tsx` (with `IncomeSources.tsx` and `taxWorking.tsx`) and `AssetsTab.tsx` (with `assetCards.tsx`).

   The figures come from a pure module, `yearSummary.ts`, which is tested on its own:
   - money in and out;
   - the balance sheet;
   - the asset groups;
   - the allowance rings;
   - the year's status.
2. **Header.**
   - ‹ year › with the status badge. The badges are "Shortfall, not all funded", "Shortfall, funded from savings", "Surplus, saved" and "Balanced".
   - The sub-line is "{scenario} · {ages}". The household name moves out, as on the board.
   - Six tabs. Outflow detail, Inheritance and Rates & bands are placeholders until FAT-105, FAT-127 and later.
3. **Summary.**
   - **Money in against money out.**
     - Money in: income, gifts and payouts, and money drawn from savings.
     - Money out: spending, tax, and money put into savings (pensions, ISAs, the reserve).
     - Anything unfunded is its own part.
   - **Shortfall or surplus card.** This card is called "Shortfall and how it was funded" in a year that draws on the reserves, and "Surplus and where it went" otherwise. It holds:
     - every row of the old "Net income vs outflows" and "Surplus / shortfall" cards;
     - the cash reserves at the end of the year.
     - The draw-order note waits for FAT-113. Today a shortfall is only funded from the cash reserve.
   - **Balance sheet.** Start, growth after charges, paid in, taken out, any other change, end, and what's owed (student loans). Then the assets by category.
   - **At a glance.** As before. "Explain this year in words" is AI, so it waits.
   - **Allowance wheels and table.**
     - Rings with real data: personal allowance, basic-rate band, savings allowance, CGT exempt amount and ISA allowance.
     - The pension (annual allowance / MPAA) and lump sum allowance rings wait for the contribution checks (FAT-103). The design spec puts the wheels there, and the engine doesn't yet report either of those allowances by year.
     - Only the ISA ring turns amber or red, as on the board.
4. **Income detail.**
   - Four tiles: gross income, income tax, net income and regular income. Regular income leaves out one-off items, and its note says what was drawn from the reserve.
   - The sources come in three views: Table (as today, columns renamed Source and Type), Cards and Visual. Cards and Visual list what isn't income in one note.
   - The tax band chart is unchanged.
   - **Total tax liability** and **Tax relief on contributions** get a big figure, rows, "Show working" (the existing working, per-person columns) and "Open full working", a dialog with "Copy as text". "Add to the report" is shown but disabled until reports exist.
   - **Against the spending target** keeps the old surplus/shortfall rows. Its working waits for Phase 6 (FAT-116).
   - **Annual allowances.** An ISA gauge per person. The pension gauge waits for FAT-103; the MPAA date shows if it applies.
   - **Net income summary.** Per person and the household. Income tax is the tax less NI and student loans, so it now includes bond-gain tax and venture relief, which the old sum left out.
5. **Assets.**
   - Four tiles: net worth, without the main home, years of spending in liquid assets (needs spending; Phase 4), and owed.
   - Visual, Cards and Table views. Visual is the default and remembered as `drill.assets`.
   - **Visual** groups the existing detailed cards under the board's section titles, with additions:
     - each person's pension tiles and an uncrystallised/drawdown split bar;
     - a bond segments grid;
     - the ISA allowance bars;
     - the cash reserves as cards.
   - The "Example" panels aren't built. Nor is Other assets (FAT-107), and Risk waits for FAT-171.
   - **Cards and Table** show start, growth after charges, paid in, taken out and end, by group, with totals.

## Tasks

- [x] yearSummary.ts and its tests
- [x] Split into per-tab files
- [x] Header and tabs
- [x] Summary
- [x] Income detail
- [x] Assets
- [x] Update the tests' queries (figures unchanged)
- [x] Full suite, test:live, vite build, dev servers
