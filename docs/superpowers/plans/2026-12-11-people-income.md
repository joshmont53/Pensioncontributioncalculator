# People and Income on the Facts Layout (Phase 3z-3) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** FAT-186 (3z-3, subtask of FAT-179). The People and Income pages move to the facts page layout (boards `FactPeople`, `FactIncome`):
- a grouped record list;
- a record panel, with type tiles when adding income;
- "More detail" sections;
- an "Import from a fact-find" button, disabled until Phase 12.

Every field and check is kept (the `FactCoverage` rows for People and Income).

**Architecture:**
- **The existing forms go into the panel.** `PersonForm` and `IncomeForm` keep their state, validation and save. A new `formId` prop on `InlineForm` drops the form's own buttons, and `RecordPanel`'s footer Save submits that form by id (`<button type="submit" form={formId}>`). No form logic is rewritten.
- **One main form per panel.** On a person, the panel's Save saves the person's details. The other parts of the person keep their own small Save, as now:
  - life expectancy in this case;
  - pension allowances;
  - the two brought-forward figures;
  - relationships.
- **Pension allowances and brought-forward figures move to the person.** They leave Pensions and Assets, so there is one place to edit each figure.

**Tech Stack:** React 18, react-router, Tailwind, Radix Sheet (through the kit's `RecordPanel`), vitest with Testing Library.

**Spec:**
- Jira FAT-186.
- `docs/superpowers/specs/2026-12-11-fat178-remaining-design.md`, "Facts pages" and Phase 3z.
- The canvas boards `FactPeople`, `FactIncome` and `FactCoverage` (the People and Income rows).

## Global Constraints

**Page text (from the boards):**
- **People:**
  - Subtitle: "The clients modelled in the cash flow, and the family and others around them."
  - Add button: "Add person".
  - Groups: "Clients" and "Family and others", each with its count.
- **Income:**
  - Subtitle: "Earnings, investment and property income, and money received. Pensions are on their own page."
  - Add button: "Add income".
- **Both pages:** a disabled "Import from a fact-find" button with the hint "Arrives in Phase 12".

**Income type tiles, as label (type), by group:**
- Earnings: Employment (`employment`), Self-employment (`self_employment`), Partnership (`partnership`).
- Investment and property: Dividends from my company (`company_dividend`), Rental income (`rental`).
- Other: Other taxable income (`other_taxable`), Other tax-free income (`other_tax_free`).
- Money received: Gift received (`gift_received`), Inheritance (`inheritance_received`), Protection payout (`protection_payout`).

**Income groups:**
- One group per person, in household order, with the total "£X a year" (see Task 3).
- Then "Rental income" (by property, no total).
- Then "Money received" (all capital inflows, every person, no total).
- State Pension, DB schemes and annuities stay as read-only rows in their person's group. They are tagged "From Pensions" and open the Pensions page, as now.

**Income form sections:**
- Details, When, and Growth and certainty.
- Money received shows only these fields: Received by, Description, Amount, Tax year received and Certainty.
- Its other fields (How often, Last tax year, How it increases) sit under "More detail", so nothing is lost: the engine handles a monthly gift.
- New money received starts as a one-off.

**Person panel, top to bottom:**
1. The person's form.
2. "Life expectancy in this case": today's figures, plus the age-at-death form.
3. "More detail ▾" sections:
   - "Pension allowances before {first year}";
   - "Brought forward from before {first year}".
4. "Relationships": only those involving this person.

Sections 2 and 3 show only for a client who is not archived, has no date of death, and has a case open.

**Panel rules:**
- The type can't change once saved. This is `RecordPanel`'s rule, as signed off in FAT-184.
- Archive and Delete live in the panel footer, with the existing confirm dialogs.
- An archived person's panel shows "Archived" and a Restore button at the top of the body.

**Other rules:**
- Nothing hard-coded: any literal number needs a `// not-config: why` comment.
- No new engine or database work.
- Golden cases and engine tests are unchanged. UI tests change only where a control moved.
- Commits start "FAT-186:" and end with the Co-Authored-By trailer.

## Review Focus

1. **Pressing Save twice quickly** in the panel must not save twice. `InlineForm` ignores a submit while saving.
2. **The panel closes only after a successful save.** On a server error it stays open and shows the message, as today.
3. **A sub-form inside a person's panel shows saved values after its save.** The sub-forms are keyed on the profile's values, so a reload refreshes them and Cancel resets them.
4. **Choosing a different type tile after typing** keeps what was typed in the fields both types share (the form isn't remounted). The default escalation follows the type only until the adviser picks one.
5. **A household with no case.** The People page still works without a case: no life expectancy, allowances or brought-forward sections, and no crash.

---

### Task 1: Kit: panel forms and row labels

**Files:**
- Modify: `src/app/kit/InlineForm.tsx`, `src/app/kit/RecordPanel.tsx`, `src/app/kit/RecordList.tsx`, `src/app/kit/PageHeader.tsx`
- Test: `tests/kitFacts.test.tsx` (new `describe('panel forms (FAT-186)')`)

**Interfaces:**
- Produces:
  - **`InlineForm`:**
    - New optional `formId?: string`. When it's set, the `<form>` gets `id={formId}` and no button row.
    - A submit while `saving` is ignored (in every mode).
  - **`RecordPanel`:**
    - New optional `formId?: string`. When set, Save is `<Button type="submit" form={formId}>` and `onSave` isn't needed (`onSave` becomes optional).
    - New optional `notice?: ReactNode`, shown at the top of the body (used for "Archived" plus Restore).
  - **`RecordRow`:** new optional `label?: string`, the button's accessible name (`aria-label`).
  - **`PageHeader`:** new optional `id?: string` on the `<h1>`.

- [ ] **Step 1: Write the failing tests**
  - `InlineForm with formId has no buttons of its own and is submitted by the panel's Save`: render `RecordPanel` with `formId="f1"` around `<InlineForm formId="f1" label="Edit X" onSubmit={spy} …>`, click "Save", and expect `spy` to have been called once. Within the form, `queryByRole('button', { name: /Save|Cancel/ })` is null.
  - `InlineForm ignores a submit while saving`: with `saving`, `fireEvent.submit(form)` doesn't call `onSubmit`.
  - `RecordRow uses its label as the button's name`: `getByRole('button', { name: 'Open Ann Smith' })`.
  - `RecordPanel shows its notice above the form`: the text appears inside the dialog, before the children.
  - `PageHeader puts the id on the heading`: `getByRole('heading', { level: 1 }).id === 'people-title'`.
- [ ] **Step 2: Run them, and see them fail**
  - Run: `pnpm vitest run tests/kitFacts.test.tsx`
  - Expected: the 5 new tests FAIL; the rest PASS.
- [ ] **Step 3: Implement** the props above. `InlineForm` wraps `onSubmit` as `(e) => { if (saving) { e.preventDefault(); return; } onSubmit(e); }`.
- [ ] **Step 4: Run them, and see them pass**
  - Run: `pnpm vitest run tests/kitFacts.test.tsx`
  - Expected: all PASS.
- [ ] **Step 5: Commit** `FAT-186: panel forms and row labels in the kit`

### Task 2: The People page

**Files:**
- Modify:
  - `src/app/cashflow/workspace/PeoplePanel.tsx` (rewritten onto the layout)
  - `src/app/cashflow/components/PersonForm.tsx` (passes `formId`)
  - `src/app/cashflow/components/RelationshipsSection.tsx` (optional `personId` filter)
  - `src/app/cashflow/workspace/PensionsPanel.tsx` (the allowances row goes)
  - `src/app/cashflow/workspace/AssetsPanel.tsx` (the two brought-forward rows go)
  - `src/app/cashflow/workspace/WorkspacePage.tsx` (People uses `PageHeader`)
- Test:
  - `tests/cashflowPeople.test.tsx`
  - `tests/cashflowLumpSumAllowanceUi.test.tsx`, `tests/cashflowCgtUi.test.tsx`, `tests/cashflowPropertyUi.test.tsx` (the controls move to People)
  - `tests/cashflowWorkspace.test.tsx` and `tests/cashflowClients.test.tsx`, wherever they open a person

**Interfaces:**
- Consumes: Task 1's `formId`, `notice`, `label` and `id`, plus `RecordGroup`, `RecordRow`, `RecordPanel`, `MoreDetail`, `PageHeader`.
- Produces:
  - `PersonForm` gets a new optional `formId?: string`, passed to `InlineForm`.
  - `RelationshipsSection` gets a new optional `personId?: string`. When set, it lists only relationships with that person on either side.
  - `PeoplePanel` keeps its props, and renders its own `PageHeader`. `WorkspacePage` renders it without `SectionPage`.

- [ ] **Step 1: Write the failing tests** in `tests/cashflowPeople.test.tsx`. Update the existing tests to the new controls, so each existing check still runs:
  - Open a person with `getByRole('button', { name: 'Open Ann Smith' })`.
  - The form is inside `getByRole('dialog', { name: 'Ann Smith' })`.
  - Save is the panel's "Save".

  New tests:
  - `groups clients and family and others, with counts`: regions "Clients" (total "2") and "Family and others" (total "1").
  - `a client's row shows life expectancy and the MPAA as tags`: "Life expectancy 89 (ONS)" and "MPAA not triggered". With `mpaaTriggeredOn: '2022-05-01'` the tag is "MPAA triggered 1 May 2022".
  - `pension allowances are under More detail on the client`: click "Pension allowances before 2026/27". The form "Pension allowances, Ann Smith" saves through `repo.profiles` as before.
  - `brought-forward figures are under More detail on the client`: "Brought forward from before 2026/27" holds the forms "Finance costs brought forward" and "Capital losses brought forward", each with only this person's box.
  - `relationships on a person are only theirs`.
  - `an archived person's panel offers Restore`.
  - `Import from a fact-find is there but disabled`.
  - `without a case, a client's panel has no case sections`.
- [ ] **Step 2: Move the allowance and brought-forward tests to People.** In `tests/cashflowLumpSumAllowanceUi.test.tsx`, `tests/cashflowCgtUi.test.tsx` and `tests/cashflowPropertyUi.test.tsx`, open the person's panel and the "More detail" section instead of the Pensions or Assets row. The assertions on values, errors and saves stay as they are.
- [ ] **Step 3: Run them, and see them fail**
  - Run: `pnpm vitest run tests/cashflowPeople.test.tsx tests/cashflowLumpSumAllowanceUi.test.tsx tests/cashflowCgtUi.test.tsx tests/cashflowPropertyUi.test.tsx`
  - Expected: FAIL (no "Open Ann Smith" button).
- [ ] **Step 4: Implement the People page**
  - **Groups:** Clients (`isClient`), then Family and others. "Show archived" stays as a switch in the header actions.
  - **Rows:** each row is a `RecordRow`:
    - `label` "Open {name}";
    - `sub` is today's `personMeta`;
    - `tags` are the role labels, "Archived", "Life expectancy {n} (ONS)" or "Life expectancy {n} (set by you)", and `allowanceMpaaTag(profile)` ("MPAA not triggered" or "MPAA triggered {date}"; add it to `lumpSumAllowance.ts` beside `allowanceSummary`).
  - **Panel:**
    - Title: the name, or "Add person". Kicker: "Client", "Family and others", or "People" when adding.
    - `formId` "person-form". The footer has Archive (for an active person, opening the existing confirm).
    - Archived: `notice` reads "Archived" with a Restore button.
  - **Sub-forms** go in the order in Global Constraints:
    - `PensionAllowancesForm` and `BroughtForwardForm` get `people={[person]}` (one each for `section24` and `capitalLosses`).
    - Each is keyed by `JSON.stringify(profile)` plus a reset counter that `onDone` increments.
    - Their saves are the same functions as in `PensionsPanel` and `AssetsPanel` today: `repo.profiles.*`, then `reload`. Move them here.
  - **Pensions and Assets:**
    - Remove the allowances row from `PensionsPanel`.
    - Remove the "Finance costs brought forward" block and the "Capital gains" section from `AssetsPanel`.
    - In each place, add one line of text: "Pension allowances are recorded on each client under People." or "Brought-forward figures are recorded on each client under People."
  - **`WorkspacePage`:** for `view === 'people'`, render `PeoplePanel` alone. The panel's `PageHeader` has `id`, and its wrapper `<section aria-labelledby>` keeps the "People" region name.
- [ ] **Step 5: Run them, and see them pass**
  - Run: the Step 3 command, plus `tests/cashflowWorkspace.test.tsx tests/cashflowClients.test.tsx tests/cashflowScenarioTimeline.test.tsx tests/cashflowPensions.test.tsx tests/cashflowDcPensions.test.tsx`
  - Expected: all PASS. Fix the person-opening queries in the last files only where they click a person.
- [ ] **Step 6: Commit** `FAT-186: People on the facts layout; allowances and brought forward on the person`

### Task 3: The Income page

**Files:**
- Modify:
  - `src/app/cashflow/workspace/IncomePanel.tsx` (rewritten onto the layout)
  - `src/app/cashflow/components/IncomeForm.tsx`
  - `src/app/cashflow/incomes.ts` (`annualIncomeTotal`)
  - `src/app/cashflow/labels.ts` (`INCOME_TYPE_TILES`)
  - `src/app/cashflow/workspace/WorkspacePage.tsx`
- Test:
  - `tests/cashflowIncomes.test.tsx`
  - `tests/cashflowCapitalInflowsUi.test.tsx`, `tests/cashflowDividendsUi.test.tsx`, and the rental and Gift Aid UI tests that add or open an income

**Interfaces:**
- Consumes: Task 1, plus `TypeTiles`.
- Produces:
  - **`IncomeForm`:**
    - New optional `formId?: string`.
    - New optional `fixedType?: IncomeType`. When it's set, the "Type of income" select isn't shown and the type follows `fixedType`; a change goes through the existing `setType`, in an effect, so the default escalation and monthly rent still apply.
    - The fields sit under the headings "Details", "When", and "Growth and certainty".
    - For `isCapitalInflow(type)`, How often, Last tax year and How it increases sit in `MoreDetail`, and a new record starts with `frequency: 'one_off'`.
  - **`annualIncomeTotal(incomes: IncomeWithDetails[], year: number): number`** in `incomes.ts`. It sums `amount × PAYMENTS_PER_YEAR[frequency]`, plus the employment bonus, over incomes that are:
    - regular, not one-off;
    - not a capital inflow;
    - not rental;
    - running in `year` (start null or ≤ year; end null or ≥ year).
  - **`INCOME_TYPE_TILES: TypeTile<IncomeType>[]`** in `labels.ts`, as in Global Constraints.

- [ ] **Step 1: Write the failing tests**
  - In `tests/cashflowIncomes.test.tsx`, add a unit `describe('annualIncomeTotal')`:
    - a £30,000 salary plus a £5,000 bonus, and £1,000 a month from another job, give 47,000;
    - a one-off, a gift, rent, and an income ending in 2025 add nothing.
  - Update the existing UI tests:
    - Open an income by its row: `label` "Open {title}, {who}" (so "Edit Acme Ltd, Ann Smith" becomes "Open Acme Ltd, Ann Smith").
    - Add one with "Add income", then a tile, then the fields, then the panel's Save.
    - Delete it from the panel footer.

  New tests:
  - `groups by person with a yearly total, then rental, then money received`.
  - `the type can't change once saved`: the panel shows the type badge and no type select.
  - `money received shows only its details, the rest under More detail`.
  - `a new gift starts as a one-off`.
  - `pension rows still open Pensions`.
  - `Import from a fact-find is there but disabled`.
- [ ] **Step 2: Run them, and see them fail**
  - Run: `pnpm vitest run tests/cashflowIncomes.test.tsx tests/cashflowCapitalInflowsUi.test.tsx tests/cashflowDividendsUi.test.tsx`
  - Expected: FAIL.
- [ ] **Step 3: Implement** `annualIncomeTotal`, `INCOME_TYPE_TILES`, the `IncomeForm` props and headings, and the page.
  - **The page:**
    - `RecordGroup` per group, with the person's total shown as `formatMoney(total) + ' a year'` when above 0.
    - `RecordRow`s keep today's summary lines as `sub`.
    - The type and certainty badges become `tags`.
  - **The panel:**
    - Kicker "Income". Title: "Add income", or the row's title.
    - Add mode: `TypeTiles` with `INCOME_TYPE_TILES`; the form appears once a type is picked.
    - Edit mode: `typeLabel = INCOME_TYPE_LABELS[type]`.
    - `formId` "income-form". Delete is in the footer.
  - **`WorkspacePage`:** render `IncomePanel` without `SectionPage`, as for People.
- [ ] **Step 4: Run them, and see them pass**
  - Run: the Step 2 command, plus every other UI test that adds or opens an income or an allowance: `tests/cashflowGiftAidUi.test.tsx tests/cashflowPropertyUi.test.tsx tests/cashflowWorkspace.test.tsx tests/cashflowScenarioTimeline.test.tsx tests/cashflowAnnuities.test.tsx tests/cashflowDbPensions.test.tsx tests/cashflowContributionsUi.test.tsx tests/cashflowScenarioChoices.test.tsx`
  - Expected: all PASS. Each such test changes only how it finds the control.
- [ ] **Step 5: Commit** `FAT-186: Income on the facts layout`

### Task 4: Full checks and build

- [ ] **Step 1:**
  - Run: `pnpm test > .superpowers/sdd/2026-12-11-people-income/suite.txt 2>&1; tail -5 …`
  - Expected: every test passes. The golden-case and engine files are unchanged (`git diff --stat main… -- tests/golden packages/core` shows nothing from this plan).
- [ ] **Step 2:**
  - Run: `pnpm test:live`
  - Expected: 126 passed.
- [ ] **Step 3:**
  - Run: `pnpm build`
  - Expected: OK. Commit the dist as before: `FAT-186: build`.

---

## Follow-up after sign-off: the person panel exactly as the FactPeople board (adviser, 2026-12-11)

The adviser asked for the client's edit panel to look exactly like the mockup. Decisions:
- **One Save** at the bottom saves everything on the person: details, then the age at death, the pension allowances and the brought-forward figures (each only if changed). Everything is checked first; nothing is saved if any check fails. This replaces the per-section Saves.
- **Choice buttons** (pills) for sex, tax residency, protection and "ONS default / Set my own", as on the board.
- **Sections** (Details; Life expectancy in this case; Pension allowances before {year} and Brought forward from before {year}, each folded with "More detail ▾" in its header) and the board's labels and notes.
- **Relationships** become an inline card on the person ("Spouse of Bob Smith, since 5 May 2001", Edit; Add relationship opens an inline form with Save and Cancel; Delete in the form). The dialog and the household-wide list go.
- **The panel doesn't cover the page:** no dimmed overlay, the list stays visible beside it (page padding), as on the board. Income gets the same panel chrome and list style (same board template).
- **The list**: rows as on the board (sub line "Born 14 March 1981 · 45 · female · rest of the UK", "Client" on the right, grey tags), the grey case-settings note and the footer line.
- Kept beyond the board: State Pension age (in the life expectancy hint), "Show archived", Restore. Not on the board's add form: in-case sections appear once the person is saved.
