# Sidebar and Navigation (Phase 3z-2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** FAT-185 (3z-2, subtask of FAT-179). The workspace sidebar follows the `Sidebar` board: a Plan group, then Facts, with counts. Every section opens as a full page in the workspace, so the slide-over over the chart and every "open in a new tab" link go. Old `?panel=` addresses redirect to the page.

**Architecture:**
- **`sections.ts`** becomes the single list of sidebar sections. Each section has:
  - a key, a label and a group (`plan` or `facts`);
  - its address segment;
  - optionally `later` (the phase it arrives in, and what it will hold).
- **`sectionPath(caseId, scenarioId, key)`** builds every section's address. The existing hand-written routes stay, and one catch-all route `cases/:caseId/scenarios/:scenarioId/:section` shows the "arrives in …" placeholder page for sections that aren't built yet. An unknown segment shows "Page not found".
- **The sidebar renders links,** not buttons. `WorkspacePage` loses the slide-over and redirects any `?panel=` address to the section's page, keeping the rest of the query.

**Tech Stack:** React 18, react-router, Tailwind, vitest with Testing Library.

**Spec:**
- Jira FAT-185.
- `docs/superpowers/specs/2026-12-11-fat178-remaining-design.md`, Phase 3z: "The sidebar: Plan, then Facts (People, Income, Pensions, Contributions, Spending, Assets, Transfers, Liabilities, Protection). Boards: `Sidebar`."
- The adviser's decision on 2026-12-11: full pages, and nothing opens a new browser tab.

## Global Constraints

- **Plan group, in this order:** Cash flow, Goals, Compare scenarios, Stress tests.
- **Facts group, in this order:** People, Income, Pensions, Contributions, Spending, Assets, Transfers, Liabilities, Protection. "Expenditure" is renamed "Spending". Goals moves from Facts to Plan.
- **Placeholders**, as `{ when, what }`:
  - Goals: Phase 7b.
  - Compare scenarios: Phase 7.
  - Stress tests: Phase 8c.
  - Spending: Phase 4.
  - Protection: Phase 4.
  - Transfers: "Next in this update". The text says transfers are still set up on each plan under Pensions and Assets until their page arrives (FAT-189).
- **Counts:** the same as today for built sections. Placeholders show their `when`. "Needs a case" shows when there's no case.
- **No `target="_blank"`** anywhere in the workspace. `NewTabIcon` is deleted.
- **Old addresses keep working:**
  - `?panel=<section>` goes to that section's page, with the other query parameters kept and `panel` dropped.
  - `?panel=expenditure` goes to Spending.
  - `?panel=pensions&pension=<id>` goes to the Pensions page with `?pension=<id>`.
- Each task ends with its named test files passing. The final task runs the full suite.
- Commits start "FAT-185:" and end with the Co-Authored-By trailer.

## Review Focus

1. **`?panel=people` for a client with no case yet.** It goes to the household's People page (`clientPeoplePath`). Any other `?panel=` with no case just drops `panel` and stays put. (Task 3: `?panel= with no case`.)
2. **An unknown section segment or `?panel=` value.** For example `/…/scenarios/<id>/nonsense` or `?panel=foo`. The segment shows "Page not found" with a way back. An unknown `panel` is dropped. (Task 3.)
3. **The current page is marked in the sidebar.** "Cash flow" is current on the chart and on a year's drill-down. Each fact page is current on its own page. Settings isn't double-marked. (Task 2.)
4. **Today's money (`?money=real`) survives the redirect.** (Task 3: `the redirect keeps the rest of the address`.)
5. **Income and Contributions open a State Pension on the Pensions page.** They used to open the slide-over from the chart. (Task 3: `opening a pension from Income goes to the Pensions page`.)

---

### Task 1: The section list and addresses

**Files:**
- Modify: `src/app/cashflow/workspace/sections.ts`
- Test: `tests/cashflowSections.test.ts` (new)

**Interfaces:**
- Produces:
  - `type SectionKey = 'cashflow' | 'goals' | 'compare' | 'stress-tests' | 'people' | 'income' | 'pensions' | 'contributions' | 'spending' | 'assets' | 'transfers' | 'liabilities' | 'protection'`.
  - `type BuiltSection = 'people' | 'income' | 'pensions' | 'contributions' | 'assets' | 'liabilities'`. This replaces `PageSection`.
  - `SECTIONS: { key: SectionKey; label: string; group: 'plan' | 'facts'; later?: { when: string; what: string } }[]`, in sidebar order.
  - `sectionSegment(key: SectionKey): string`. The segment is `''` for cashflow (the scenario's own address) and the key for the rest.
  - `sectionPath(caseId: string, scenarioId: string, key: SectionKey): string`. It uses `scenarioPath` and adds `/${segment}` when the segment isn't empty.
  - `laterSection(segment: string): Section | null`: a section with `later` whose segment matches, otherwise null.
  - `sectionForPanel(panel: string | null): SectionKey | null`. It maps the old `?panel=` values: the six built ones, `expenditure`→`spending`, `goals`, `protection`. Anything else gives null.
  - `openingScenario` is unchanged. Delete `FACT_SECTIONS`, `FactSection`, `isFactSection` and `PageSection` once Task 2 and Task 3 stop using them. Grep and ledger any other users.

- [ ] **Step 1: Write the failing tests** `tests/cashflowSections.test.ts`:
  - `the sidebar lists Plan then Facts in the board's order`: the labels by group equal the Global Constraints lists.
  - `placeholders name their phase`:
    - Goals is `Phase 7b`, Compare scenarios `Phase 7`, Stress tests `Phase 8c`, Spending and Protection `Phase 4`.
    - Transfers is `Next in this update`.
    - People, Income, Pensions, Contributions, Assets and Liabilities have no `later`.
  - `sectionPath gives each section's address`:
    - `sectionPath('c1','s1','cashflow')` is `/cash-flow/cases/c1/scenarios/s1`.
    - `'income'` adds `/income`.
    - `'stress-tests'` adds `/stress-tests`.
  - `laterSection finds placeholders only`: `'spending'` is the Spending section. `'income'` and `'nonsense'` are null.
  - `sectionForPanel maps old ?panel= values`: `'income'`→`'income'`, `'expenditure'`→`'spending'`, `'goals'`→`'goals'`, `'foo'`→null, null→null.
  - Run `npx vitest run tests/cashflowSections.test.ts`. Expected: FAIL (the exports don't exist).
- [ ] **Step 2: Implement** the new exports. Keep the old exports for now, so the app still builds.
- [ ] **Step 3: Run** the test file. Expected: PASS.
- [ ] **Step 4: Commit** "FAT-185: one list of sidebar sections".

### Task 2: The sidebar as links (Plan, then Facts)

**Files:**
- Modify: `src/app/cashflow/workspace/WorkspaceSidebar.tsx`, `src/app/cashflow/workspace/WorkspacePage.tsx` (the props it passes), `src/app/cashflow/workspace/icons.tsx` (delete `NewTabIcon`)
- Test: `tests/cashflowWorkspace.test.tsx` (the "the sidebar" describe), plus the other tests that click a Facts button. Grep for `name: 'Facts'` (about 10 files) and change clicks on buttons to the links.

**Interfaces:**
- Consumes: `SECTIONS`, `sectionPath`, `SectionKey` (Task 1).
- Produces: the sidebar props replace `panel`, `onOpenSection` and `sectionHref` with:
  - `current: SectionKey | null`;
  - `sectionHref: (key: SectionKey) => string | null`. It gives null when the section can't open here: there's no case, except for People, which goes to `clientPeoplePath`.
- Each section is a `<Link>`, with `aria-current="page"` when it's `current`. Its accessible name is the label plus the note.
  - A section that can't open is a `<span aria-disabled="true">` with the note "Needs a case".
  - The groups are two navs, `aria-label="Plan"` and `aria-label="Facts"`, each with a heading.
- `WorkspacePage` passes `current`:
  - `cashflow` for the `timeline` and `year` views;
  - the view's key for fact views;
  - the later section's key on a placeholder page (Task 3);
  - null on `assumptions`.

- [ ] **Step 1: Rewrite the sidebar tests in `tests/cashflowWorkspace.test.tsx`:**
  - `shows the household, the open case and scenario, Plan, Facts and Settings`:
    - The Plan rows' text is `['Cash flow', 'GoalsPhase 7b', 'Compare scenariosPhase 7', 'Stress testsPhase 8c']`.
    - The Facts rows are `['People2', 'Income1', 'Pensions0', 'Contributions0', 'SpendingPhase 4', 'Assets0', 'TransfersNext in this update', 'Liabilities0', 'ProtectionPhase 4']`.
    - Settings is as before.
  - `every section is a link to its page in this tab`:
    - The Income link's href is `${at}/income`, and Spending's is `${at}/spending`.
    - No link in the sidebar has a `target` attribute.
    - There's no link named `/new tab/`.
  - `marks the page you're on`:
    - On `at`, Cash flow has `aria-current="page"`.
    - On `${at}/years/2026`, Cash flow is still current.
    - On `${at}/income`, Income is current and Cash flow isn't.
  - `with no case, People opens the household's page and the rest need a case`: on a client with no case, the People href is `clientPeoplePath(client.id)`, and Income is not a link and shows "Needs a case".
  - Delete the test `opens People and Income in a new tab…`.
  - Update the other files' Facts clicks: `getByRole('button', { name: /^Income/ })` becomes `getByRole('link', { name: /^Income/ })`. Where a test then expected the slide-over dialog, assert the page heading instead.
  - Run the workspace test file. Expected: FAIL.
- [ ] **Step 2: Implement** the sidebar and the `WorkspacePage` props. The slide-over can still open through `?panel=` until Task 3. Delete `NewTabIcon` and its imports.
- [ ] **Step 3: Run** `npx vitest run tests/cashflowWorkspace.test.tsx` and each file changed in Step 1. Expected: PASS.
- [ ] **Step 4: Commit** "FAT-185: sidebar of Plan and Facts links".

### Task 3: Full pages only: placeholders, the redirect, and no slide-over

**Files:**
- Modify: `src/app/cashflow/CashFlowApp.tsx` (add the catch-all route), `src/app/cashflow/workspace/WorkspacePage.tsx`, `src/app/cashflow/workspace/sections.ts` (delete the old exports), `src/app/kit/index.ts`, `dev/preview/KitGallery.tsx`
- Delete: `src/app/kit/SlideOver.tsx`. Its only user was `WorkspacePage`; `RecordPanel` (FAT-184) takes its place.
- Test: `tests/cashflowWorkspace.test.tsx`, `tests/cashflowClients.test.tsx:175`, `tests/cashflowScenarioTimeline.test.tsx:112`

**Interfaces:**
- Consumes: `laterSection`, `sectionForPanel`, `sectionPath` (Task 1); `current` (Task 2).
- Produces:
  - The route `cases/:caseId/scenarios/:scenarioId/:section`, with element `<WorkspacePage view="section" />`. `WorkspaceView` gains `'section'`.
  - Inside `WorkspacePage`, `view === 'section'` reads `useParams().section`:
    - `laterSection(segment)` renders `SectionPage` with the label as the `h1` and the text "Arrives in {when}" (or "Not scheduled yet") followed by `what`;
    - a null section renders `NotFound` "Page", with a link back to the scenario.

- [ ] **Step 1: Rewrite the slide-over tests** (the "slide-over editors" describe becomes "section pages"):
  - `a section for a later phase opens a page that names the phase`: open `${at}/spending`. Expect `heading level 1 'Spending'`, the text `Arrives in Phase 4` and no dialog. Spending is current in the sidebar.
  - `an unknown section address says the page wasn't found`: `${at}/nonsense` shows `Page not found` and a link to `at`.
  - `Income is a page; the chart updates after saving there`. Edit the Acme income on `${at}/income` to 80,000 and wait for the save. Then click Cash flow, and the 2026/27 row shows `£80,000` gross. This keeps the old test's engine cross-check.
  - `old ?panel= addresses open the page`:
    - `${at}?panel=income` gives the path `${at}/income` with an empty search;
    - `${at}?panel=expenditure` gives `${at}/spending`.
  - `the redirect keeps the rest of the address`: `${at}?money=real&panel=people` gives `${at}/people` with the search `?money=real`.
  - `?panel= with no case`:
    - on a client with no case, `?panel=people` gives `clientPeoplePath`;
    - `?panel=income` stays on the client's address with `panel` dropped;
    - `?panel=foo` on `at` drops `panel`.
  - `opening a pension from Income goes to the Pensions page`: on `${at}/income`, open the State Pension link. The path becomes `${at}/pensions` with `?pension=<id>`, and that pension is open.
  - `People shows each client's State Pension age and age at death in this case`: the same assertions, on `${at}/people` with no dialog.
  - Update `cashflowClients.test.tsx:175` and `cashflowScenarioTimeline.test.tsx:112` to expect the page addresses.
  - Run them. Expected: FAIL.
- [ ] **Step 2: Implement:**
  - Add the route.
  - Add the `section` view.
  - Replace the slide-over block with an effect-free redirect:
    - if `search.get('panel')` is set, compute the target and `return <Navigate to={target} replace />` before rendering;
    - do this after the address checks, so a case address with `?panel=` first resolves its scenario;
    - the existing redirects from a client or case address to its scenario carry the query string (`location.search`), so a `?panel=` on an old case address survives to be redirected next.
  - Make `openPension` always `navigate(sectionPath(c.id, scenario.id, 'pensions') + '?pension=' + id)`.
  - Delete `panelDescription`, the `SlideOver` import, `openSection` and `NewTabIcon`.
  - Update the `SectionPage` comment ("a section on a page of its own in the workspace").
  - Delete `SlideOver` from the kit, and its card in `KitGallery`.
  - Delete the old exports in `sections.ts`.
- [ ] **Step 3: Run** the three test files. Expected: PASS.
- [ ] **Step 4: Commit** "FAT-185: sections open as full pages; old ?panel= addresses redirect".

### Task 4: Checks and checkpoint

- [ ] **Step 1:** Run `grep -rn "_blank\|NewTab\|SlideOver\|panel=" src/app/cashflow src/app/kit`. Expected: only `LifeExpectancyPanel`'s external ONS source link, which goes to a government site and is not a workspace page. Ledger it as kept.
- [ ] **Step 2:** Run:
  - `npx tsc -p tsconfig.cashflow.json`;
  - `npx vitest run --maxWorkers=4` (full suite; name any failure);
  - `pnpm test:live`;
  - `pnpm build`, then commit `dist` as "FAT-185: build".
- [ ] **Step 3: Checkpoint.**
  - Report what was tried: the preview app at `http://localhost:5010/cash-flow` with the stand-in data, using the sidebar links and an old `?panel=` address, by fetching the pages. There's no browser here.
  - Then stop for the adviser to try it signed in on dev. Don't start FAT-186.
