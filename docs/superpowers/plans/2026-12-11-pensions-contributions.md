# Pensions and Contributions on the facts layout (FAT-187) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Pensions and Contributions look and work exactly like the `FactPensions` and `FactContributions` boards. Contributions becomes the one page for money going in. No field is lost and the engine doesn't change.

**Architecture:** Both pages follow People (FAT-186):
- a PageHeader;
- RecordGroups of RecordRows per person, with a total;
- the non-modal RecordPanel with `panelSpace`;
- TypeTiles in add mode;
- one form per type, built from PanelSection and ChoicePills, submitted by the footer's Save.

What hangs off a saved record (contributions, withdrawals, transfers, scenario choices) sits in bordered sub-cards under the form. Each sub-card has scenario pills and an inline grey form, like the Relationships card. VCT, EIS and SEIS subscriptions stay per-scenario events. The Contributions form saves one copy per scenario ticked.

**Tech Stack:** React 18, Vite, Tailwind tokens, zod schemas from `@calc/core/cashflow`, vitest + Testing Library.

**Spec:**
- `docs/superpowers/specs/2026-12-11-fat178-remaining-design.md` (Phase 3z);
- Jira FAT-187;
- boards `FactPensions`, `FactContributions` and `FactCoverage` on the canvas (artifact a1b3132d…, `project/*.dc.html`).

## Global Constraints

- Keep every field and option the app has today. These coverage rows are this ticket's checklist: Pensions DC, DB, State Pension and Annuity; Pension choices; Withdrawal plans; Transfers; Contributions (pension, LISA, Gift Aid); Assets › New subscriptions.
- Validation is unchanged: the same schemas and the same messages. Errors show under the field and the panel stays open.
- Tests and golden cases pass unchanged. No changes to `packages/core`.
- Literal numbers in `src/app/cashflow/**/*.ts` need a `// not-config: why` comment.
- Out of scope, because they need engine work:
  - risk level (FAT-171): the Growth field stays as it is today;
  - ISA, general account and bond top-up payments, and "only from surplus income" (FAT-103): no tiles for them yet.
- Page copy, word for word:
  - Pensions sub: "Pension pots, final salary schemes, State Pensions and annuities. Allowances and protections are on each person."
  - Pensions note: "Lump sum allowances, protections, the MPAA date and small pots taken are set on each person (People)."
  - Contributions sub: "All money going in: pensions, ISAs, general accounts, bonds, VCT, EIS and SEIS, and Gift Aid."
  - Footer line on both pages: "Click a record to edit it. Facts are the same in every scenario; plans for a scenario sit on the record, under “in each scenario”."

## Decisions for review

1. **Copies across scenarios.** A VCT, EIS or SEIS subscription saved in several scenarios is several events. The list shows copies that are the same (holding, amount, years, increases, carry back) as one row, tagged with their scenario names, or "Every scenario".
   - Opening that row ticks those scenarios.
   - Save writes the form to every ticked scenario: it updates the copy there or adds one.
   - Save deletes the copies in scenarios that were unticked.
   - Once one copy is edited on its own, it no longer matches, so it shows as its own row. (Untick it in the shared row, then add it again with only its scenario ticked.)
2. **Pension contributions are edited on Contributions.** The pension's "Contributions" sub-card lists them, each with Edit, which opens the Contributions page on that payment. Its "Add contribution" opens the Contributions page in add mode with the pot chosen. The board's note reads "All the options are on the Contributions page."
3. **Base scenario choices.**
   - The Base tab for State Pension deferral, and for when a DB scheme is taken, says "Base uses the pension’s own figures above." Today the base scenario has no choices.
   - Withdrawals and transfers work in every scenario, Base included, as today.
4. **No Archive on pensions or contributions.** The data has no archive for them, so the footer shows Delete only.
5. **Assets keeps a read-only list.** A VCT, EIS or SEIS holding lists the subscriptions into it, by scenario, with "Edit on Contributions". A Lifetime ISA lists its payments the same way. The full restyle of Assets is FAT-188.

## Review Focus

1. A subscription ticked into a scenario that already has an identical copy must not be added twice.
2. Unticking every scenario: refuse with "Tick at least one scenario". Don't delete the lot.
3. Opening a pension from Income or Contributions (the `initialOpen` link) opens its panel.
4. A DC pot that is new in a scenario (scenarioPlan) shows only in that scenario, with its "New in" tag, as today.
5. Deleting a pot still says what else goes (withdrawals, transfers, contributions), as today.

---

### Task 1: Kit — the sub-card

**Files:**
- Create: `src/app/kit/SubCard.tsx`; export from `src/app/kit/index.ts`
- Modify: `src/app/cashflow/components/PersonRelationships.tsx` (use SubCard; no visible change)
- Test: `tests/kitFacts.test.tsx`

**Interfaces:**
- Produces:

  ```ts
  SubCard(props: {
    title: string; note?: ReactNode;
    addLabel?: string; onAdd?: () => void; adding?: boolean; addDisabled?: boolean;
    scenarios?: { id: string; name: string }[]; scenarioId?: string; onScenario?: (id: string) => void;
    items: { key: string; text: ReactNode; editLabel: string; onEdit: () => void }[];
    empty: string;
    children?: ReactNode;
  }): JSX.Element
  ```

  - `section` named by its h3.
  - The add button reads "Close" while `adding`.
  - Scenario pills: `role=group`, aria-label "Scenario", aria-pressed.
  - Items are `<li>` with text and an "Edit" button (aria-label `editLabel`).
  - `children` is the inline grey form box.

- [ ] Step 1: write the tests 'a sub-card lists items with Edit, and Add reads Close while adding' and 'scenario pills choose the scenario', following the board.
- [ ] Step 2: run `npx vitest run tests/kitFacts.test.tsx`. Expected: FAIL (no SubCard).
- [ ] Step 3: implement SubCard. Move PersonRelationships onto it.
- [ ] Step 4: run kitFacts and cashflowPeople. Expected: PASS.
- [ ] Step 5: commit "FAT-187: the sub-card in the kit".

### Task 2: Pensions page — list, panel and the four forms

**Files:**
- Modify: `src/app/cashflow/workspace/PensionsPanel.tsx` (rewrite)
- Modify: `src/app/cashflow/components/{DcPensionForm,DbPensionForm,StatePensionForm,AnnuityForm}.tsx`:
  - add `formId`;
  - sections and pills as on the board;
  - the `label`/`extra`/own buttons go when `formId` is given.
- Create: `src/app/cashflow/pensionList.ts`:
  - `pensionGroupTotal(...)`: "£150,000 + State Pension";
  - `pensionRowValue(...)`: "£150,000" or "£11,973 a year".
- Test: `tests/cashflowPensionsUi.test.tsx`
- Update tests: Pensions, DbPensions, Annuities, StatePension, LumpSumAllowanceUi (the Pensions note).

**Interfaces:**
- Consumes: SubCard (Task 1); RecordPanel, panelSpace, TypeTiles, PanelSection, ChoicePills, MoneyInput (kit).
- Produces: `PensionsPanel` props unchanged, plus `scenarios: Scenario[]` (WorkspacePage passes `data.scenarios`).
- Panel:
  - kicker "Pensions · {type label}";
  - title "Edit: {title}" or "Add pension";
  - typeLabel is one of "Defined contribution", "Defined benefit", "State Pension", "Annuity";
  - saveLabel is "Save changes" or "Add pension".
- Tiles, in board order, each with its description:
  - Defined contribution: "SIPP, personal, workplace, GPP, SSAS";
  - Defined benefit: "Final salary or career average";
  - State Pension: "From a forecast or qualifying years";
  - Annuity: "Already bought, in payment".

  State Pension is disabled when every client has one.
- Sections, titles verbatim (anything marked "more" sits under More detail):
  - DC: "The plan"; "Growth, charges and risk"; "Tax-free cash, protected age and guarantees" (more).
  - DB: "The scheme"; "Increases"; "Early and late retirement" (more); "Tax-free cash, death and transfer value" (more).
  - State Pension: "Whose"; "The figures"; "Before April 2016 (basic and additional)" (more).
  - Annuity: "The annuity"; "Increases and term"; "Joint life".
- Field labels: the board's where it names the field; today's where the board leaves a field out. Pills replace selects for:
  - whose;
  - basis;
  - revaluation and increase type;
  - tax-free cash choice;
  - joint life.

  Selects stay for pension type and for lists longer than 7.
- Add mode ends with "Once it’s saved, add here: {the type's sub-cards, lower case, joined by ‘; ’}."

- [ ] Step 1: write the tests:
  - 'groups by person with totals and the board's rows';
  - 'adds each type from its tile';
  - 'edits a DC pot in the panel and saves with Save changes';
  - 'shows the same validation messages under the fields';
  - 'Delete asks first and says what else goes';
  - 'opening from Income opens the panel'.
- [ ] Step 2: run them. Expected: FAIL.
- [ ] Step 3: implement. Rewrite the four forms (keep their parse/validate code; change the markup) and the page.
- [ ] Step 4: run the new and updated pension tests. Expected: PASS.
- [ ] Step 5: commit "FAT-187: Pensions on the facts layout".

### Task 3: What hangs off a pension, in each scenario

**Files:**
- Modify:
  - `src/app/cashflow/components/DcWithdrawalPlans.tsx`;
  - `DcTransfers.tsx` / `PlanTransfers.tsx` (pension use);
  - `PensionChoice.tsx`: render inside SubCard, with scenario pills; the inline form keeps its fields and checks.
- Modify: `src/app/cashflow/workspace/PensionsPanel.tsx` (the sub-cards under each saved record).
- Test: `tests/cashflowPensionsUi.test.tsx`; update `tests/cashflowDcWithdrawals*.test.tsx`, `cashflowTransfers*.test.tsx` and `cashflowScenarioChoices*.test.tsx` where they find these by old names.

**Interfaces:**
- Consumes: SubCard. The `scenarios` prop (Task 2) starts on the open scenario.
- Sub-cards:

  | Record | Sub-card | Add label |
  |---|---|---|
  | DC | "Contributions" (no pills; note "All the options are on the Contributions page."; see decision 2) | "Add contribution" |
  | DC | "Withdrawals in each scenario" | "Add withdrawal" |
  | DC | "Transfers in each scenario" | "Add transfer" |
  | DB (not in payment) | "When it’s taken, in each scenario" | "Set for this scenario" |
  | State Pension | "Deferral in each scenario" | "Set for this scenario" |

  Empty text: "None in {scenario}.", or for Contributions "None yet.". Base choice text: see decision 3.
- Produces: the `onOpenContribution(id | {potId})` prop on PensionsPanel, which WorkspacePage wires to navigate to Contributions.

- [ ] Step 1: write the tests:
  - 'withdrawals are listed per scenario and added from the sub-card';
  - 'a DB scheme's start in another scenario is set from its sub-card';
  - 'Base says it uses the pension's own figures';
  - 'a transfer is added to a new plan in the scenario, as before';
  - 'Add contribution goes to Contributions with the pot chosen'.
- [ ] Step 2: run. Expected: FAIL.
- [ ] Step 3: implement.
- [ ] Step 4: run the pension, withdrawal, transfer and choice tests. Expected: PASS.
- [ ] Step 5: commit "FAT-187: a pension's plans in each scenario".

### Task 4: Contributions — all money going in

**Files:**
- Modify: `src/app/cashflow/workspace/ContributionsPanel.tsx` (rewrite).
- Modify: `src/app/cashflow/components/PensionContributions.tsx`: export `ContributionForm` with `formId`; the pension form as on the board; the list part goes.
- Create:
  - `src/app/cashflow/components/SubscriptionPanelForm.tsx`: VCT, EIS or SEIS, with "In which scenarios";
  - `src/app/cashflow/subscriptionCopies.ts`:
    - `groupCopies(events, scenarios): { key; events: ScenarioEvent[]; scenarioIds: string[] }[]`;
    - `copyChanges(group, ticked, values): { save: [id|null, ScenarioEventSave][]; remove: string[] }`.
- Modify: `src/app/cashflow/workspace/AssetsPanel.tsx`: NewSubscriptions goes; a read-only "Paid in" list with "Edit on Contributions" (decision 5).
- Delete: `src/app/cashflow/components/NewSubscriptions.tsx`.
- Modify: `WorkspacePage.tsx`: Contributions gets scenarios, events, investments and the open/add links.
- Test:
  - `tests/cashflowSubscriptionCopies.test.ts` (unit);
  - `tests/cashflowContributionsUi.test.tsx`;
  - update `tests/cashflowVentureUi*.test.tsx`, `cashflowLisa*.test.tsx`, `cashflowGiftAid*` (wherever they open these forms).

**Interfaces:**
- Tiles, in this order:
  - "Pension contribution": "Salary sacrifice, net pay, relief at source, employer only";
  - "Lifetime ISA payment": "25% government bonus";
  - "VCT, EIS or SEIS": "Income tax relief; carry back";
  - "Gift Aid donation": "Extends the basic-rate band".
- Groups:
  - one per person, with the total, e.g. "£9,000 a year into pensions";
  - "Joint" only when a payment has more than one owner.
- Rows:
  - title "Into {pot or account}" or "Gift Aid to {charity}";
  - sub as today's summary;
  - value "£X a year";
  - tags: scenario names or "Every scenario", for subscriptions.
- Form sections:
  - pension: "Into"; "How much"; "When and growth".
  - LISA: "Into"; "How much"; "When and growth".
  - VCT, EIS or SEIS: "Into"; "How much"; "When"; "In which scenarios". Its note is verbatim: "Saved once for each scenario ticked; change one later without changing the others." The ticks are Switches labelled with the scenario name. The open scenario is ticked by default when adding.
  - Gift Aid: "To"; "How much"; "When and growth".
- Pension Contributions on this page is the full form (decision 2). Lifetime ISA and Gift Aid stay the same in every scenario.

- [ ] Step 1: write the unit tests for `groupCopies` and `copyChanges`:
  - identical copies group together;
  - changed params split them;
  - ticking a scenario adds one copy;
  - unticking deletes that copy;
  - an existing copy is updated, never duplicated (Review Focus 1);
  - no ticks gives an error (Review Focus 2).
- [ ] Step 2: run. Expected: FAIL.
- [ ] Step 3: implement `subscriptionCopies.ts`.
- [ ] Step 4: run. Expected: PASS.
- [ ] Step 5: write the UI tests:
  - 'groups payments by person with totals';
  - 'adds a pension contribution from the tile, through an employment';
  - 'adds a VCT subscription to two scenarios, saved once in each';
  - 'unticking a scenario removes that copy';
  - 'Lifetime ISA payment needs a Lifetime ISA on Assets first';
  - 'Gift Aid as before';
  - 'Assets lists what is paid into a holding, with a link here'.
- [ ] Step 6: run. Expected: FAIL.
- [ ] Step 7: implement the page, the forms, the Assets list and the WorkspacePage wiring.
- [ ] Step 8: run the full suite, then `pnpm test:live` and `pnpm build`. Expected: all pass; live tests 126; build OK.
- [ ] Step 9: commit "FAT-187: Contributions holds all money going in" (with dist).

### Final

- One opus whole-branch review against this plan.
- Fix pass.
- Ask the adviser to sign off both screens against their boards.
