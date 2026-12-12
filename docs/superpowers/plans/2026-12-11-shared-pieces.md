# Shared Pieces (Phase 3z-1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** FAT-184 (3z-1, subtask of FAT-179) builds the shared pieces the restyled screens use, each shown on the `/kit` gallery with tests:
- the Cards / Table / Visual view switch, with the choice remembered per adviser per tab in Supabase;
- the grouped record list;
- the 580px record panel, with type tiles and "More detail";
- scenario tabs on a record;
- the four-step add page.

**Architecture:**
- The pieces that only draw things go in `src/app/kit`. They don't call the repository, and they're tested in jsdom like the rest of the kit.
- The remembered view takes three parts:
  - A new table, `view_preferences`, with one row per adviser per view key. It's written by a `set_view_preference` function, in the same way as `client_opens` and `mark_client_opened`.
  - A `viewPreferences` group on the repository.
  - A `useViewPreference(key, views, fallback)` hook. It reads from one cache per signed-in session, held by `ViewPreferencesProvider`. `RepositoryProvider` mounts that provider, so every existing mount gets it.
- Nothing moves onto these pieces yet. Screens move in FAT-185 to FAT-190. `SlideOver` stays until FAT-185 removes it.

**Tech Stack:** React 18, Tailwind tokens (`theme.css`), Radix Sheet (`components/ui/sheet`), zod, vitest with Testing Library, Supabase (Postgres) migrations.

**Spec:**
- Jira FAT-184.
- `docs/superpowers/specs/2026-12-11-fat178-remaining-design.md`: Views, Facts pages, Adding assets and spending, and Phase 3z.
- Boards on the FAT-178 canvas:
  - `FactIncome`: the facts page, the record panel and the scenario tabs.
  - `AddAsset` and `AddSpending`: the add page.
  - `Views`: the three views.

## Global Constraints

- Screens import from `src/app/kit`, not `components/ui` (kit/index.ts header).
- Styling comes from the existing tokens (`text-ink`, `text-ink-muted`, `bg-surface-sunken`, `border-line`, `shadow-panel`, `brand`). Add no new colours. `tests/kit.test.tsx` keeps the tokens in sync.
- Nothing hard-coded beyond layout. The widths are taken from the boards: panel 580px, preview column 320 to 400px, form column at least 560px. They're layout, not settings, so give each a `// not-config: layout from the FAT-178 board` comment.
- Copy fixed by the boards:
  - The view switch: "Cards", "Table", "Visual".
  - The type tiles: "What are you adding?" in add mode. In edit mode: "The type can’t change once saved."
  - "More detail".
  - The panel buttons: "Save" (or a caller label), "Cancel", "Archive", "Delete".
  - The add page: "Back", "Next" and "Cancel".
- Accessibility follows the kit's patterns: labelled groups, `aria-pressed` for toggles, `aria-current` for the current step, and `aria-expanded` for disclosures.
- Each task ends with `npx tsc -p tsconfig.cashflow.json` and the task's vitest files passing.
- The database work goes to dev only: `supabase db push --remote --dry-run`, then `--yes`, then `pnpm db:types`.
- Commits start "FAT-184:" and end with the Co-Authored-By trailer.

## Review Focus

1. **A saved view that a tab no longer offers.** For example, "visual" is saved but the tab now offers only Cards and Table. The tab shows the fallback and never breaks. (Task 2: `useViewPreference ignores a saved view the tab doesn't offer`.)
2. **Saving or loading the views fails or is slow.** The tab shows the fallback at once and the switch still changes the view for this visit. A failed save never shows an error, the same as `useMarkClientOpened`. (Task 2: `shows the fallback while loading` and `keeps the choice for the visit when saving fails`.)
3. **The same tab shown twice, or a tab revisited in one session.** Both agree, and there is no second request. (Task 2: `one request per session; two users of a key agree`.)
4. **A click outside the record panel while typing.** The panel stays open, so the adviser doesn't lose what they typed. Only Cancel, × or Escape close it. (Task 4: `RecordPanel ignores a click outside`.)
5. **Jumping ahead to a step that isn't ready on the add page.** Steps the caller hasn't unlocked are disabled. (Task 6: `StepPage disables steps that can't be visited`.)

---

### Task 1: The `view_preferences` table and repository

**Files:**
- Create: `supabase/migrations/20261222000000_view_preferences.sql`, `supabase/tests/view_preferences.sql`, `packages/core/src/cashflow/schemas/viewPreferences.ts`
- Modify: `packages/core/src/cashflow/index.ts` (export it), `src/app/cashflow/data/repository.ts` (after `clientOpens`), `src/app/cashflow/data/database.types.ts` (regenerated), `src/app/cashflow/data/driftCheck.ts`, `tests/cashflow/fakeRepository.ts`, `tests/live/cashflowLiveQueries.test.ts`, `dev/preview/main.tsx` (seed none)
- Test: `tests/cashflowViewPreferences.test.ts`

**Interfaces:**
- Produces:
  - `ViewModeSchema = z.enum(['cards', 'table', 'visual'])` and `type ViewMode`.
  - `ViewPreferenceSchema = z.object({ viewKey: z.string().regex(/^[a-z][a-z0-9_.-]{0,63}$/), view: ViewModeSchema, ownerId: id, updatedAt: timestamp })` and `type ViewPreference`.
  - `repo.viewPreferences.list(): Promise<ViewPreference[]>`.
  - `repo.viewPreferences.set(viewKey: string, view: ViewMode): Promise<ViewPreference>`. It validates both arguments with the schemas before the call.
  - View keys are dotted names chosen by screens, e.g. `facts.income` or `drill.assets`.

- [ ] **Step 1: Write the SQL test** `supabase/tests/view_preferences.sql`, in the style of `client_opens.sql` (one transaction, rolled back; two auth users; `raise exception 'FAIL: …'`). It asserts:
  - `set_view_preference('facts.income','table')` returns a row with `owner_id` = the caller.
  - Calling it again with `'cards'` keeps one row for that key and updates `view` and `updated_at`.
  - `'diagram'` is refused (check constraint).
  - A key `'Facts Income'` is refused (check constraint).
  - User B sees none of user A's rows, and B's call for the same key makes B's own row.
  - `anon` can't select.
- [ ] **Step 2: Run** `supabase db query --remote --yes -f supabase/tests/view_preferences.sql`. Expected: an error that the function doesn't exist.
- [ ] **Step 3: Write the migration.**
  - The table `view_preferences`:
    - `owner_id uuid not null default auth.uid() references auth.users on delete cascade`;
    - `view_key text not null check (view_key ~ '^[a-z][a-z0-9_.-]{0,63}$')`;
    - `view text not null check (view in ('cards','table','visual'))`;
    - `updated_at timestamptz not null default now()`;
    - `primary key (owner_id, view_key)`.
  - Comments on the table and function.
  - Row-level security with select, insert and update for the owner only, as `client_opens` does. `revoke all … from anon`.
  - The function `set_view_preference(p_view_key text, p_view text) returns public.view_preferences`:
    - `security invoker`, `set search_path = ''`;
    - an upsert on `(owner_id, view_key)` that sets `view` and `updated_at = now()`;
    - execute granted to `authenticated` only.
  - Apply it with `supabase db push --remote --dry-run`, then `--yes`. Then run `pnpm db:types`.
- [ ] **Step 4: Run** the SQL test again. Expected: PASS. Then run `pnpm db:test` and `pnpm db:advisors`. Expected: all PASS, and no new advisor warnings for `view_preferences`.
- [ ] **Step 5: Write the failing vitest** `tests/cashflowViewPreferences.test.ts` against `fakeRepository`:
  - `set then list returns the saved view per key`: set `facts.income` to `table`, then `facts.people` to `cards`. `list()` gives both.
  - `set replaces the view for a key`: set it twice, and there is one row with the second view.
  - `set refuses an unknown view or a badly formed key before calling the database`: `set('facts.income','diagram' as ViewMode)` and `set('Facts Income','table')` both reject with `RepositoryError` code `validation`.
  - Run it. Expected: FAIL (there's no `viewPreferences`).
- [ ] **Step 6: Implement** the schema, `repo.viewPreferences`, the fake group (`db.viewPreferences`, `initial.viewPreferences?: ViewPreference[]`, `vi.fn` wrappers like `clientOpens`), the `driftCheck` row (`MatchesRow<ViewPreference, RowOf<'view_preferences'>>`), and the live calls `list: () => r.viewPreferences.list()` and `set: () => r.viewPreferences.set('facts.income', 'cards')`.
- [ ] **Step 7: Run** the vitest file, `npx tsc -p tsconfig.cashflow.json` and `pnpm test:live`. Expected: PASS. The live run gets 42501 for both new calls.
- [ ] **Step 8: Commit** "FAT-184: remembered views (data)".

### Task 2: The `ViewSwitch` and `useViewPreference`

**Files:**
- Create: `src/app/kit/ViewSwitch.tsx`, `src/app/cashflow/hooks/useViewPreference.tsx` (with `ViewPreferencesProvider`)
- Modify: `src/app/kit/index.ts`, `src/app/cashflow/data/RepositoryProvider.tsx` (wrap children in `ViewPreferencesProvider`)
- Test: `tests/kitFacts.test.tsx` (new; used again by Tasks 3 to 6), `tests/cashflowViewPreferences.test.ts` (extended; becomes `.tsx`)

**Interfaces:**
- Consumes: `ViewMode`, `repo.viewPreferences` (Task 1).
- Produces:
  - `ViewSwitch({ label, value, onChange, views = ['cards','table','visual'], className }: { label: string; value: ViewMode; onChange: (v: ViewMode) => void; views?: ViewMode[]; className?: string })`. It's built on `SegmentedControl`, with the labels Cards, Table and Visual.
  - `useViewPreference(viewKey: string, views: ViewMode[], fallback: ViewMode): [ViewMode, (v: ViewMode) => void]`.
  - `ViewPreferencesProvider({ children })`.

- [ ] **Step 1: Write the failing tests.**
  - In `kitFacts.test.tsx`:
    - `ViewSwitch offers only the views given and reports the choice`. Render it with `views={['cards','table']}`. Expect a group named by `label` holding the buttons "Cards" (pressed) and "Table", with no "Visual". Clicking Table calls `onChange('table')`.
  - In `cashflowViewPreferences.test.tsx`, render a small component that uses the hook inside `RepositoryProvider` with the fake:
    - `shows the saved view`: seed `facts.income = table`, and it shows "table" after load.
    - `shows the fallback while loading`: the list promise is held, and the fallback shows at once.
    - `switching saves the choice`: `set` is called with `('facts.income','visual')`, and the view changes at once.
    - `keeps the choice for the visit when saving fails`: `set` rejects; the view stays "visual" and no alert renders.
    - `useViewPreference ignores a saved view the tab doesn't offer`: seed `visual`, pass `views=['cards','table']`, fallback `cards`, and it shows "cards".
    - `one request per session; two users of a key agree`: two components with the same key. `list` is called once. Switching one updates both.
    - `a failed load falls back without an error`: `list` rejects; the fallback shows and switching still works.
  - Run them. Expected: FAIL (modules missing).
- [ ] **Step 2: Implement** `ViewSwitch` and the hook.
  - The provider loads `list()` once, lazily, when the first hook mounts. It holds a `Map<string, ViewMode>`.
  - `set` updates the map first, then calls the repository and ignores a failure (add a comment saying why, as `useMarkClientOpened` has).
  - Export `ViewSwitch` and `type ViewMode` from the kit index. Import `ViewMode` from `@calc/core` so there's one definition.
- [ ] **Step 3: Run** both files, `tests/kit.test.tsx` and `npx tsc -p tsconfig.cashflow.json`. Expected: PASS.
- [ ] **Step 4: Commit** "FAT-184: view switch, remembered per adviser".

### Task 3: The grouped record list and the page header

**Files:**
- Create: `src/app/kit/RecordList.tsx`, `src/app/kit/PageHeader.tsx`
- Modify: `src/app/kit/index.ts`
- Test: `tests/kitFacts.test.tsx`

**Interfaces:**
- Produces:
  - `PageHeader({ title, description, actions }: { title: ReactNode; description?: ReactNode; actions?: ReactNode })` renders an `h1`. It is the facts-page header from `FactIncome`, which has "Import from a fact-find" and Add in `actions`.
  - `RecordGroup({ title, total, children }: { title: string; total?: ReactNode; children: ReactNode })` renders a `<section aria-labelledby>`. Its heading row shows the name, with the total right-aligned in tabular figures.
  - `RecordRow({ title, sub, tags, value, onSelect, selected }: { title: ReactNode; sub?: ReactNode; tags?: string[]; value?: ReactNode; onSelect: () => void; selected?: boolean })` is one `<button type="button">` for the whole row, with `aria-current="true"` when selected. Tags render as `Badge tone="outline"`.

- [ ] **Step 1: Write the failing tests.**
  - `RecordGroup is a named section with its total`: a group named "Employment" with total "£100,000". `getByRole('region', { name: 'Employment' })` contains "£100,000".
  - `RecordRow is one keyboard-reachable button that selects the record`: the button's name includes "Ann’s salary" and "£45,000 a year". Clicking it calls `onSelect`. The tags "Earnings" and "PAYE" show.
  - `RecordRow marks the open record`: when `selected`, `aria-current` is "true".
  - `PageHeader shows the title as the page heading with its actions`: `getByRole('heading', { level: 1, name: 'Income' })` and the action button are both present.
  - Run them. Expected: FAIL.
- [ ] **Step 2: Implement** the components, and export them.
- [ ] **Step 3: Run** `tests/kitFacts.test.tsx`. Expected: PASS.
- [ ] **Step 4: Commit** "FAT-184: grouped record list".

### Task 4: The record panel, type tiles and "More detail"

**Files:**
- Create: `src/app/kit/RecordPanel.tsx`, `src/app/kit/TypeTiles.tsx`, `src/app/kit/MoreDetail.tsx`
- Modify: `src/app/kit/index.ts`
- Test: `tests/kitFacts.test.tsx`

**Interfaces:**
- Produces:
  - `RecordPanel({ open, onOpenChange, kicker, title, typeLabel, saveLabel = 'Save', onSave, saving, onArchive, onDelete, children })`.
    - `typeLabel?: string` is given in edit mode. It shows as a badge with "The type can’t change once saved."
    - `onSave: () => void`.
    - `onArchive` and `onDelete` are optional. Their buttons show only when given.
    - The panel is a Radix Sheet from the right, `sm:max-w-[580px]`. It has a header (kicker, title and ×), a scrolling body, and a footer outside the scroll area: Save, then Cancel, then Archive and Delete on the right.
    - The `onInteractOutside` event is prevented.
  - `TypeTiles<T extends string>({ label = 'What are you adding?', options, value, onChange })`.
    - `options` is `{ value: T; label: string; description?: string; group?: string }[]`.
    - It renders a labelled group of `aria-pressed` buttons, with group headings when options carry `group`.
  - `MoreDetail({ title = 'More detail', defaultOpen = false, children })` renders a heading, plus a toggle button with `aria-expanded` and `aria-controls`. The children render only when open.

- [ ] **Step 1: Write the failing tests.**
  - `RecordPanel: a 580px dialog named by its title, with Save and Cancel`:
    - `getByRole('dialog', { name: 'Ann’s salary' })` is present.
    - Save calls `onSave`.
    - Cancel calls `onOpenChange(false)`.
    - There are no Archive or Delete buttons when no handlers are given.
  - `RecordPanel in edit mode shows the type and Archive / Delete`: the dialog shows "Employment" and "The type can’t change once saved.", and Archive and Delete call their handlers.
  - `RecordPanel ignores a click outside`: `fireEvent.pointerDown(document.body)` leaves `onOpenChange` not called with `false`. Escape does call it.
  - `RecordPanel keeps the footer out of the scrolling body`: the Save button is not inside the element with `data-panel-body`.
  - `TypeTiles marks the chosen type and groups the options`: "What are you adding?" names the group. The chosen tile is pressed. Clicking another calls `onChange` with its value. Group headings show.
  - `MoreDetail is closed by default and opens on click`: the child isn't in the DOM, the toggle has `aria-expanded="false"`, and after a click the child shows and it's `"true"`.
  - Run them. Expected: FAIL.
- [ ] **Step 2: Implement** the components on `Sheet`, using `SlideOver` as the pattern. Add `data-panel-body` to the scrolling body. Export them.
- [ ] **Step 3: Run** `tests/kitFacts.test.tsx` and `tests/kit.test.tsx`. Expected: PASS.
- [ ] **Step 4: Commit** "FAT-184: record panel".

### Task 5: Scenario tabs on a record

**Files:**
- Create: `src/app/kit/ScenarioTabs.tsx`
- Modify: `src/app/kit/index.ts`
- Test: `tests/kitFacts.test.tsx`

**Interfaces:**
- Consumes: `TabList` (kit).
- Produces: `ScenarioTabs({ title, scenarios, value, onChange, addLabel, onAdd, note, children })`.
  - `scenarios` is `{ id: string; name: string }[]`, and `value` is a scenario id.
  - `onAdd?: () => void` shows an `addLabel` button in the header row.
  - `children` is the content for the selected scenario (its items, or an `InlineForm`). It renders inside `role="tabpanel"`, labelled by the selected tab.

- [ ] **Step 1: Write the failing tests.**
  - `ScenarioTabs shows the selected scenario's content in a tab panel`:
    - Pass the scenarios Base and Retire at 60, with Base selected.
    - The tab "Base" is `aria-selected`.
    - `getByRole('tabpanel', { name: 'Base' })` contains the children.
    - Clicking "Retire at 60" calls `onChange` with its id.
  - `ScenarioTabs offers Add only when onAdd is given`: an "Add a withdrawal" button calls `onAdd`, and is absent without `onAdd`.
  - `ScenarioTabs with one scenario still names it`: a single tab, Base, selected.
  - Run them. Expected: FAIL.
- [ ] **Step 2: Implement** it on `TabList`, using `useId` for the tab and panel ids. Export it.
  - This needs `TabList` to accept optional tab ids for `aria-controls` and `id`. Extend `TabList` with `idPrefix?: string` and keep its current output when that's absent.
- [ ] **Step 3: Run** `tests/kitFacts.test.tsx` and `tests/kit.test.tsx`. Expected: PASS.
- [ ] **Step 4: Commit** "FAT-184: scenario tabs on a record".

### Task 6: The four-step add page

**Files:**
- Create: `src/app/kit/StepPage.tsx`
- Modify: `src/app/kit/index.ts`
- Test: `tests/kitFacts.test.tsx`

**Interfaces:**
- Produces: `StepPage<S extends string>({ crumb, title, description, steps, current, onStep, canVisit, onBack, onNext, nextLabel = 'Next', nextDisabled, preview, children })`.
  - `crumb` is `{ label: string; to: string }`. It's the breadcrumb link and the target of Cancel.
  - `steps` is `{ id: S; label: string }[]`, an ordered list (`<ol aria-label="Steps">`). The current step has `aria-current="step"`, and each step shows its number.
  - `canVisit?: (id: S) => boolean` disables the steps it returns false for. The current step is always enabled.
  - `onBack` shows "Back" when it's given.
  - `preview` renders in `<aside aria-label="Preview">`, sticky at top 16px, 320 to 400px wide. The form column is at least 560px and wraps under the preview on narrow screens (flex-wrap, as on the board).
  - The step labels come from callers. The spec's four labels are "What it is", "Details", "In each scenario" or "Over time and scenarios", and "Check and save".

- [ ] **Step 1: Write the failing tests** (inside `MemoryRouter`).
  - `StepPage lists the steps and marks the current one`: four steps. "2 Details" has `aria-current="step"`, and the others don't.
  - `StepPage disables steps that can't be visited`: `canVisit = (id) => id !== 'check'`. The "Check and save" button is disabled, and clicking it doesn't call `onStep`. Clicking "What it is" calls `onStep('what')`.
  - `StepPage shows the preview beside the form`: `getByRole('complementary', { name: 'Preview' })` contains the preview content.
  - `StepPage: Cancel goes back to the page it came from; Back and Next call their handlers`: the Cancel link's `href` is `/assets`. "Back" is absent without `onBack`. "Next" is disabled when `nextDisabled`.
  - Run them. Expected: FAIL.
- [ ] **Step 2: Implement** it and export it.
- [ ] **Step 3: Run** `tests/kitFacts.test.tsx`. Expected: PASS.
- [ ] **Step 4: Commit** "FAT-184: four-step add page".

### Task 7: The `/kit` gallery, checks and sign-off

**Files:**
- Modify: `dev/preview/KitGallery.tsx`
- Test: the whole suite

- [ ] **Step 1: Add the gallery cards.** Use the board's sample data: Ann's salary £45,000, Bob's salary £55,000, and the State Pensions.
  - "Views": a `ViewSwitch` driving a small Cards, Table or Visual rendering of the same incomes. Use local state; the gallery has no adviser.
  - "Facts page": `PageHeader`, then the Employment and State Pension groups, with rows that open the panel.
  - "Record panel": buttons that open it in add mode (with `TypeTiles`: Employment, Self-employment, Rental, Other) and in edit mode (with `MoreDetail`, and `ScenarioTabs` for Base and Retire at 60 with an `InlineForm`).
  - "Add page": a `StepPage` with the four asset steps and a small preview, which walks Back and Next.
- [ ] **Step 2: Run the checks:**
  - `npx tsc -p tsconfig.cashflow.json`;
  - `npx vitest run --maxWorkers=4`;
  - `pnpm test:live`;
  - `pnpm db:test`;
  - `pnpm build`.

  Expected: all pass. The full suite must be green; name any failure.
- [ ] **Step 3: Look at the gallery in the real app.**
  - Run `pnpm preview:cashflow` and open `http://localhost:5010/kit`.
  - Check each card at 1440px and at a narrow width.
  - Check that the panel footer stays put while the body scrolls.
  - Report plainly what was tried. The remembered view can only be tested signed in, on the dev app, so it's for the adviser to try.
- [ ] **Step 4: Commit** "FAT-184: shared pieces on the /kit gallery".
- [ ] **Step 5: Checkpoint.** Stop and report to the user for sign-off of `/kit`, per the checkpoint rule. Don't start FAT-185.
