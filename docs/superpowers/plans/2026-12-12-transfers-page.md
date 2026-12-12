# Transfers page (FAT-189) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a Transfers facts page that looks and works exactly like the `Transfers` board. It shows one scenario at a time, following the scenario open in the sidebar, and uses the FAT-168 engine unchanged.

**Architecture:**
- **Route:** `…/scenarios/:scenarioId/transfers` → `WorkspacePage view="transfers"` → `TransfersPanel`. Transfers stop being a "later" section.
- **`src/app/cashflow/transferPage.ts`** (pure, tested):
  - the scenario's plans as a transfer sees them;
  - each pair's kind, or the reason it can't happen;
  - row text (amount, costs, notes, warnings);
  - the "What happens" lines;
  - whether a copy can go to a scenario.
- **Allowed pairs:** the same rules as the plan sub-cards, which already use `investmentTransferTargets`, `bondTransferTargets` and same-person DC pots. They are built on `transferKind` and `transferOwnersOk`, so the page and the sub-cards can't disagree.
- **`TransfersPanel.tsx`:**
  - PageHeader, with a Flow / Table switch remembered as `facts.transfers` (Flow is stored as `cards`) and "Add transfer";
  - a scenario bar with a count on each tab (picking a tab opens that scenario's Transfers page);
  - the "When" timeline;
  - the Flow rows or the Table;
  - the board's footnote.
- **`TransferDrawer.tsx`** is the RecordPanel for adding and editing:
  - 1. From: tiles;
  - 2. To: a list, with greyed-out plans and their reasons, plus "+ A new plan in {sc}";
  - the kind box;
  - 3. Details: the kind's sections, as on the board;
  - "What happens".
- **Copy to another scenario:** a FormDialog. Scenarios that don't have both plans are greyed out, with the reason.
- **"+ A new plan"** opens Add asset (or Pensions, for a pension source) with "New in this scenario" ticked. Once saved, it comes back here with the drawer open, From and To filled in.

**Constraints:**
- No change to `packages/core`. The existing transfer tests and golden cases stay as they are.
- Each plan's own record still lists its transfers (PlanTransfers is unchanged).
- Literal numbers in `src/app/cashflow/**/*.ts` need a `// not-config:` comment. Tax figures in "What happens" come from Settings (`resolveYearConfig`): `cgt.*` and `isa.annualLimit`.

## Decisions for review
1. **Repeat each year is dropped.** The engine has no repeating transfer.
2. **Fields the board leaves out** (an exit charge outside pensions; months out of the market on cash and bond moves): they aren't shown. On edit, any value already saved is kept, and it shows in the row's Costs or Notes.
3. **"Transfer: All of it" on Bed and ISA and on paying cash into an ISA** is the engine's "The rest of the ISA allowance", as on the plan sub-cards. Paying cash into an ISA keeps that choice, which the app already has.
4. **Bond method pills:** the method can't be chosen separately, because the target decides it. The pill the target doesn't allow is greyed out, with the reason.
5. **The timeline's right-hand text** shows the clients' life events in the projection's span: State Pension age and final year. The board's "retires" and "downsizing" aren't modelled yet.
6. **Row warnings** are the projection's own warnings for that transfer, from the open scenario's projection.
7. **"Notes"** are built from the transfer (method, segments, block transfer, months out, contributions follow). There's no free-text note on a transfer.
8. **The sidebar** shows Transfers as "{scenario} · {count}", as on the Sidebar board.
9. **"What happens" leaves out tax figures it can't read from Settings.** The bond surrender line says "its own allowance for tax-deferred withdrawals", not "5%". CGT is shown at both the basic and the higher rate, because the client's band isn't known until the projection.
10. **A new plan for a transfer** starts with the record's "Scenario" (or, for a pension, "Tax-free cash…") section open, so the ticked "new in this scenario" switch can be seen. A VCT, EIS or SEIS product doesn't get the switch ticked, because nothing is transferred into them.

## Tasks
- [x] 1. `transferPage.ts` and its tests: plans, pair kinds and reasons, row text, What happens, copy checks.
- [x] 2. The page: route, section, TransfersPanel (Flow, Table, timeline, scenario bar), with tests.
- [x] 3. The drawer: add and edit for every kind, with delete; tests that save each kind.
- [x] 4. Copy to another scenario; tests.
- [x] 5. "+ A new plan": Add asset and Pensions presets, and the return to Transfers; tests.
- [x] 6. Checks: full suite, test:live, build, dev server; review; commit; close FAT-189.
