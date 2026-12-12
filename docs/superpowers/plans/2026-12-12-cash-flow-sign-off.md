# FAT-191: the cash flow page, the facts check and sign-off

**Goal:** the cash flow page on the CashFlow board's layout, from what the engine
has today; every FactCoverage row checked in the app; `docs/cashflow/ui.md` updated.

## Decisions

- The header line is the board's: "2026/27 to 2070/71 · Ann to 90, Bob to 85".
  The case's details are in the case menu; Settings and assumptions keeps them.
- The four tiles are the board's: Shortfall starts, Net worth today, Peak liquid
  savings, IHT at second death (Not yet, Phase 8). Figures from
  `scenarioHeadlines` (`yearSummary.ts`), which only adds up the engine's years.
- Peak liquid savings is everything but property (pensions, bonds, ISAs, general
  accounts, cash), as the board's note says; not the drill-down's `liquidAssets`.
- Left out, with the reason in `ui.md`: Last run, the Net assets switch
  (FAT-111), stress chips, IHT estimate and Monte Carlo (Phase 8), goals
  (FAT-180), the assistant, and the bars' split by income type with the
  spending line (Phase 4).

## Tasks

1. `scenarioHeadlines`, `savingsOutsideHome` with unit tests. Done.
2. `ScenarioKpis` in place of `KeyFigures`; `ScenarioHeader` takes `span`. Done.
3. Update the chart and cases tests. Done.
4. The facts check: `docs/cashflow/fact-coverage.md`. Done.
5. `docs/cashflow/ui.md`. Done.
6. Full suite, golden cases, `pnpm test:live`, `vite build`, typecheck (14 known errors).
