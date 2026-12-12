# Assets and Liabilities on the facts layout (FAT-188) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Assets and Liabilities look and work exactly like the `Assets`, `FactAssets`, `AddAsset` and `FactLiabilities` boards, for the types built so far: cash accounts, investments (GIA, ISA, LISA, VCT, EIS, SEIS), bonds, property and student loans. No field is lost and the engine doesn't change.

**Architecture:**
- **The Assets page** has a PageHeader with a Cards / Table / Visual switch, remembered with `useViewPreference('assets', …)`. This is the first use of the FAT-184 view switch.
- **A saved asset** opens in the non-modal RecordPanel, which holds:
  - the type's form, built from PanelSection and ChoicePills as on the FactAssets board;
  - SubCards with scenario pills for what hangs off the record.
- **"Add asset"** goes to a new route, `…/assets/new`, a StepPage with four steps and a live preview.
  - The step 2 form is the same component as the panel's. It stays mounted, hidden, on steps 3 and 4, so its values survive.
  - Step 3's plans are held in memory and saved after the asset on step 4.
- **Liabilities** follows People, Income and Pensions: grouped rows, RecordPanel, type tiles.

**Tech Stack:** React 18, react-router, Vite, Tailwind tokens, zod schemas from `@calc/core/cashflow`, vitest + Testing Library.

**Spec:**
- `docs/superpowers/specs/2026-12-11-fat178-remaining-design.md` (Phase 3z);
- Jira FAT-188;
- boards `Assets`, `FactAssets`, `AddAsset`, `FactLiabilities` and `FactCoverage` (artifact a1b3132d…, `project/*.dc.html`).

## Global Constraints

- **Keep every field, option and check the app has today.** These coverage rows are the checklist:
  - Assets: Cash account, Investment account, Subscription lots, Sales, Investment bond, Bond withdrawals, Property, Property finance costs (interim), Property sale;
  - Liabilities: Student loan.
- **Validation is unchanged:** the same schemas and messages. Errors show under the field, and the panel (or step) stays put.
- **Tests and golden cases pass unchanged in meaning.** UI tests change only their queries. There are no changes to `packages/core`.
- **Literal numbers** in `src/app/cashflow/**/*.ts` need a `// not-config: why` comment.
- **Out of scope, because they need engine work or a later ticket.** None of these is shown, and none is faked:
  - risk level and attitude to risk (FAT-171);
  - the cash reserve floor (FAT-109);
  - "Then buy a new home for" (downsizing, FAT-119);
  - business, car, art and collectables, and Premium Bonds (FAT-107). Their tiles show greyed out.
  - mortgages, loans and credit (Phase 4). Their tiles show greyed out, titled "Arrives in Phase 4".
  - bond top-ups and cash saving (FAT-103).
- **The interim "finance costs" field stays** (memory: it goes in FAT-101). It sits in "Purchase, for capital gains tax".
- **Page copy, word for word:**
  - Assets title "Assets"; sub "Property, investments, bonds, cash and other assets. Pensions are on their own page."
  - Liabilities title "Liabilities"; sub "Mortgages, loans, credit and student loans."
  - Footer line on both pages: "Click a record to edit it. Facts are the same in every scenario; plans for a scenario sit on the record, under “in each scenario”."
  - Add page: title "Add an asset", crumb "Assets", sub "`{client name}` · `{case name}`. Facts are the same in every scenario; step 3 is what happens to it in each one."; steps "What it is", "Details", "In each scenario", "Check and save"; buttons "Continue", "Check and save" (on step 3), "Save asset", "Save and add another".
  - Field labels, pills, section titles, notes and sub-card titles: as in the boards' SPEC data, listed per task below.

## Decisions for review

1. **The three views.** The `Assets` board and the `FactAssets` board are both "the Assets page".
   - **Cards:** the FactAssets grouped list (RecordGroup and RecordRow, as on every other facts page).
   - **Table:** the Assets board's table.
   - **Visual:** the Assets board's "What they own" blocks and "Who owns what".
   - Clicking a row, a table row or a block opens the record panel.
   - The Assets board's card grid isn't used.
   - The Assets board's "Add debt" button and its liabilities and pensions stay off this page: the ticket limits the views to cash, investments, bonds and property.
2. **No risk level.**
   - The Table drops its "Risk level" column.
   - The Visual drops "Investments and pensions by risk level".
   - Both come back with FAT-171.
3. **Step 3 before the asset exists.** Sales, withdrawals, a property sale and transfers can be added on step 3. They're saved after the asset on "Save asset".
   - "Paying in" on step 3 reads "Once it’s saved, add payments on Contributions." (A payment needs the account's id.)
   - If the asset saves but a plan fails, the page opens the asset on the Assets page with the error: "The asset is saved; `{n}` plan(s) didn’t save: `{message}`."
4. **The preview's facts** read "Assets today: £A → £B" and "Assets: n → n+1", not "Net worth": debts aren't modelled until Phase 4. "Where it will show" lists only what's true today (Task 6).
5. **Board text left out because it isn't true:**
   - "Saved as a draft as you go" (nothing saves before step 4);
   - "Shortfall draw order" and "Inheritance tax" lines in the preview (Phase 6, FAT-125);
   - the "A mortgage on it" linked record (Phase 4).
6. **Transfers** keep PlanTransfers' own form. The Transfers page (FAT-189) restyles it. Here the card is titled "Transfers in each scenario", with scenario pills and the board's note.

## Review Focus

1. A plan that is new in a scenario (`scenarioId`) only shows that scenario's pill, and lists only on that scenario's Assets page, as today.
2. Step 4 "Save asset" with drafts: the plans are saved with the new asset's id, never "draft". A failed plan doesn't lose the asset.
3. Leaving step 2 with errors keeps the adviser on step 2. Going back from step 4 to 2 keeps what was typed.
4. Deleting an asset still names its sales, withdrawals, transfers and rents, as today.
5. A one-owner wrapper (ISA, LISA, VCT, EIS, SEIS, cash ISA) offers no "Joint" pill.

---

### Task 1: The asset list (pure)

**Files:**
- Create: `src/app/cashflow/assetList.ts`
- Test: `tests/cashflowAssetList.test.ts`

**Interfaces:**
- Produces:

  ```ts
  type AssetKind = 'cash' | 'inv' | 'bond' | 'prop';
  type AssetRec = { kind: 'cash'; record: CashAccount } | { kind: 'inv'; record: Investment } | { kind: 'bond'; record: Bond } | { kind: 'prop'; record: Property };
  interface AssetRow { id: string; kind: AssetKind; group: AssetGroup; title: string; sub: string; value: number; owner: string; typeLabel: string; tags: string[]; flow: string }
  type AssetGroup = 'Property' | 'Investments and bonds' | 'Cash';
  assetRows(recs: AssetRec[], ctx: { people: Person[]; scenario: Scenario | null; events: ScenarioEvent[]; contributions: Contribution[]; incomes: IncomeWithDetails[] }): AssetRow[]
  assetGroups(rows: AssetRow[]): { name: AssetGroup; total: number; rows: AssetRow[] }[]   // board order: Property, Investments and bonds, Cash; empty groups dropped
  ownerTotals(rows: AssetRow[], people: Person[]): { name: string; value: number }[]       // each client's own plus their share of joint, then "Joint" total of joint plans
  ASSET_TYPE_LABELS: Record<AssetKind, string>  // 'Cash account', 'Investment account', 'Investment bond', 'Property'
  ```

- [ ] **Step 1: Write the failing tests**
  - `owner`: one owner gives their first name; two owners give "Joint".
  - `sub`, per kind:
    - cash: `"Easy access · 3.5%"`, or `"Easy access · cash setting"` when the rate is blank; `"Cash ISA"` is added for an ISA.
    - inv: `"Stocks and shares ISA · income reinvested"`; a GIA adds `" · base cost £22,000"`; "paid out" for the income paid out.
    - bond: `"Onshore · 100 segments · May 2026"`. The segments are the sum over the premiums; the month is the first premium's.
    - prop: `"Main home · joint tenants · property growth"`, or `"… · 3% a year"` when its rate is set; "tenants in common" when that applies.
  - `tags`, from the open scenario only, each prefixed with `"{scenario}: "`:
    - sales, from the `salesFor` summary;
    - bond withdrawals;
    - the property sale;
    - transfers out;
    - plus `newInText(scenario.name)` for a plan new in it.
  - `flow` (the Table's "Money in or out"): the tags joined with "; ", with LISA payments first (`"£4,000 a year in (Contributions)"`). "Held at value" when it's empty.
  - `assetGroups`: the order is Property, Investments and bonds, Cash; totals are the sum of `value` (a scenario's new plan counts 0); empty groups are dropped.
  - `ownerTotals`: £100k Ann-only plus a £50k joint 50/50 gives Ann £125,000, Bob £25,000, Joint £50,000.

- [ ] **Step 2: Run it, watch it fail**
  Run: `pnpm vitest run tests/cashflowAssetList.test.ts`
  Expected: FAIL, module not found.

- [ ] **Step 3: Implement `assetList.ts`**
  Reuse `salesFor`, `withdrawalsFor`, `propertySaleFor`, `transfersFor`, the existing summary helpers, `newInText`, `formatMoney` and `contributionYearly`. Comment each literal.

- [ ] **Step 4: Run it, watch it pass.** Expected: PASS.

- [ ] **Step 5: Commit** `FAT-188: the asset list`

### Task 2: The four asset forms on the panel layout

**Files:**
- Modify: `components/CashAccountForm.tsx`, `InvestmentForm.tsx`, `BondForm.tsx`, `PropertyForm.tsx`
- Test: update `tests/cashflowCashAccountsUi.test.tsx`, `cashflowInvestmentsUi`, `cashflowBondsUi`, `cashflowPropertyUi`, `cashflowCgtUi`, `cashflowLisaUi`, `cashflowVentureCapitalUi`, `cashflowScenarioPlansUi` (queries only)

**Interfaces:**
- Each form's props become those of DcPensionForm (FAT-187), plus a preset:

  ```ts
  { formId: string; caseId; clientId; valuationDate; people: Person[]; record?: X; scenario?: ScenarioPlanTarget | null;
    label: string; onSave: (v: XSave) => Promise<void>; onDone: () => void; preset?: Partial<Fields> }
  ```

  - `extra` and InlineForm go: the RecordPanel footer's Save and Delete replace them.
  - `preset` sets the starting fields for a new record (the step 1 product).
  - Each form also exports `type XPreset = Partial<Fields>`.
- Owner pills: each client's first name, then "Joint" when there are two clients and the wrapper allows joint ownership. The share box is labelled "`{First}`’s share", with the hint "Joint plans can be split unevenly".

The sections, labels and pills, from the FactAssets board. Every label not listed keeps today's hint text as its hint.
- **Cash.**
  - "The account": Name; Account type (Current / Easy access / Notice / Fixed term); Tax (Taxable / Cash ISA); Balance; As at; Interest a year (optional).
  - "Ownership": Owner; the share.
  - "Scenario" (More detail): the scenario plan switch.
- **Investment.**
  - "The account": Account type (General account / Stocks and shares ISA / Lifetime ISA / VCT / EIS / SEIS; disabled once saved, hint "The type can’t change once saved."); Name; Value; Valued at; Base cost (only where the wrapper has one today, hint "For capital gains tax").
  - "Growth, charges and income": Growth a year (optional, placeholder "The investment return setting"); Annual charge (optional); Income yield (optional); Income (Reinvested / Paid out to cash).
  - "Ownership".
  - "Scenario" (More detail).
- **Bond.**
  - "The bond": Type (Onshore / Offshore); Name; Value; Valued at; Growth a year (optional); Annual charge (optional).
  - "Premiums", with the note "Each premium starts its own `{allowance.rateText}` allowance.": repeat rows Paid on / Amount / Segments, "+ Add another", and × "Remove row".
  - "History before the valuation date" (More detail): Withdrawals to date; Gains already taxed; "`{rateText}` allowance available".
  - "Ownership", with the scenario plan switch.
- **Property.**
  - "The property": Name; Use (Main home / Second home / Buy-to-let / Holiday let / Commercial / Land / Overseas); Value; Valued at; Growth a year (optional, placeholder "Property growth assumption").
  - "Ownership": Owner; Held as (Joint tenants / Tenants in common), shown when Joint; the share, shown when tenants in common.
  - "Purchase, for capital gains tax" (More detail): Purchase price; Purchase date; Purchase costs; Capital improvements; "Lived in as the main home" repeat rows From / To; the interim finance costs box.

- [ ] **Step 1: Update the UI tests' queries** to the new labels and pills, and click 'More detail ▾' where needed. Add one new test per form: `preset` fills the fields (e.g. `{ wrapper: 'isa', name: 'Bob’s ISA' }`).
- [ ] **Step 2: Run them, watch them fail.** Run: `pnpm vitest run tests/cashflowCashAccountsUi.test.tsx tests/cashflowInvestmentsUi.test.tsx tests/cashflowBondsUi.test.tsx tests/cashflowPropertyUi.test.tsx`. Expected: FAIL on the labels.
- [ ] **Step 3: Rewrite the four forms.** Keep `fromRecord`, `toSave` and the validation as they are; only the layout changes.
- [ ] **Step 4: Run them, watch them pass.** Expected: PASS.
- [ ] **Step 5:** Commit together with Task 3 (AssetsPanel must render the new forms for the suite to be green).

### Task 3: The Assets page: views, the record panel and its sub-cards

**Files:**
- Modify: `workspace/AssetsPanel.tsx` (rewrite)
- Modify: `components/InvestmentSales.tsx`, `BondWithdrawals.tsx`, `PropertySale.tsx`, `SubscriptionLots.tsx`, `PaidIn.tsx`
- Modify: `workspace/WorkspacePage.tsx` (no SectionPage for assets; `?asset=` opens a record; pass `scenarios` and every scenario's plans as `everyInvestment`, `everyCashAccount`, `everyBond`; `onOpenContribution` gains `{ assetId }`)
- Modify: `workspace/ContributionsPanel.tsx` (`initial.asset` opens add mode with the subscription or LISA form and that account chosen)
- Test: the UI tests in Task 2, plus `cashflowPropertySalesUi`, `cashflowInvestmentTransfersUi`, `cashflowCashBondTransfersUi`, `cashflowBedAndSippUi`, `cashflowWorkspace`, `cashflowContributionsUi`

**Interfaces:**
- Consumes: Task 1 `assetRows`, `assetGroups`, `ownerTotals`, `ASSET_TYPE_LABELS`; Task 2's forms.
- Produces: `AssetsPanel` props as today, plus `scenarios`, `everyInvestment`, `everyCashAccount`, `everyBond`, `initialOpen?: string | null`, `addPath: string`, `onOpenContribution(to: { id } | { assetId })`.
- Sub-components become SubCards with `scenarios`, `scenarioId` and pills, like DcWithdrawalPlans:
  - `InvestmentSales({ scenarios, scenarioId, investment, … })`: "Sales in each scenario", "Add sale". Fields: Sell (An amount / All of it); Amount a year; First tax year; Last tax year (optional, "Every year"); Increases (None / CPI / Fixed rate); Increase a year; "Reason (Lifetime ISA only)" (First home / Terminal illness / Other, hint "Other reasons pay the `{lisa charge}` withdrawal charge"). Every existing field is kept.
  - `BondWithdrawals`: "Withdrawals in each scenario", "Add withdrawal". Fields: Withdraw (An amount / % of premiums / All of it); Amount a year; Rate a year; How (Across all segments / By cashing in whole segments); First / Last tax year; Increases; Increase a year.
  - `PropertySale`: "Sale in each scenario", "Add sale". Fields: Tax year; Price (optional, placeholder "Its projected value"); Sale costs (optional).
  - `SubscriptionLots`: "Subscription lots (VCT, EIS, SEIS)", "Add subscription". Fields: Subscribed on; Amount; Tax year relief claimed (today's carry-back hint). No pills.
  - `PaidIn`: "Paying in, in each scenario", with the note "Set up on Contributions, where the ISA allowance and reliefs are checked; it opens with this account filled in. Listed here so the record shows everything." and the add button "Add on Contributions". Pills for subscriptions; LISA payments show under every pill.
  - Transfers: PlanTransfers titled "Transfers in each scenario", with the board's notes. A VCT, EIS or SEIS gets the card with the note only: "Nothing can be transferred out of a VCT, EIS or SEIS."
  - Property "Linked records": the note "So rent, mortgage interest and the sale all know which property they belong to.", one item per rent ("Rent from it: `{description}` on Income"), and the link "Open Income".
- Page layout:
  - Header actions: "Import from a fact-find" (disabled, "Arrives in Phase 12"); ViewSwitch label "View"; "Add asset" as a link to `addPath`.
  - Panel: kicker "Assets · `{type}`"; title "Edit: `{name}`"; typeLabel; "Save changes"; Delete with today's ConfirmDialog texts.
  - Table columns: Name, Type, Owner, Value, Money in or out.
  - Visual: "What they own" section with the heading "What they own, and what they owe", with flex blocks per group (a name and value only when it's 10% or more of the total) and a legend. Then "Who owns what" bars from `ownerTotals`, with the note "Joint plans count half each unless split unevenly."

- [ ] **Step 1: Write the failing tests** in `tests/cashflowAssetsPage.test.tsx`:
  - the three views switch, and the choice is saved through the view preference store;
  - the Cards groups show their totals;
  - clicking a table row opens "Edit: Joint savings";
  - a sale added in a second scenario's pill saves with that `scenarioId`;
  - `?asset=` opens the panel;
  - "Add on Contributions" calls `onOpenContribution({ assetId })`;
  - a scenario's new plan shows only its own pill.

  Update the other UI tests' queries.
- [ ] **Step 2: Run them, watch them fail.** Run: `pnpm vitest run tests/cashflowAssetsPage.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement** the panel rewrite, the sub-cards, the WorkspacePage wiring and the ContributionsPanel `asset` prefill.
- [ ] **Step 4: Run the full suite.** Run: `pnpm test > .superpowers/sdd/2026-12-11-assets-liabilities/t3.log; tail -20 …`. Expected: all pass.
- [ ] **Step 5: Commit** (Tasks 2 and 3) `FAT-188: Assets on the facts layout, with views`

### Task 4: The Add asset page

**Files:**
- Create: `src/app/cashflow/addAsset.ts`, with the products, `checkRows` and `previewFor`
- Create: `src/app/cashflow/workspace/AddAssetPage.tsx`
- Modify: `CashFlowApp.tsx`: route `cases/:caseId/scenarios/:scenarioId/assets/new` → `<WorkspacePage view="add-asset" />`
- Modify: `WorkspacePage.tsx`: `WorkspaceView` gains `'add-asset'`, which renders AddAssetPage with the sidebar's Assets active
- Test: `tests/cashflowAddAsset.test.ts` (pure) and `tests/cashflowAddAssetUi.test.tsx`

**Interfaces:**
- Consumes: Task 2's forms (`preset`), Task 3's sub-cards (with a draft record), and the StepPage kit.
- Produces:

  ```ts
  interface Product { id: string; label: string; desc: string; group: 'Investments' | 'Cash and savings' | 'Investment bonds' | 'Property' | 'Other assets'; kind: AssetKind | null; preset: object; badge?: 'New'; later?: string }
  PRODUCTS: Product[]
  checkRows(kind: AssetKind, values: CashAccountSave | InvestmentSave | BondSave | PropertySave, people: Person[]): { title: string; rows: { l: string; v: string }[] }[]
  previewFor(kind, values, terms: { growth: number }, current: { count: number; total: number }): { kind: string; name: string; value: string; tags: string[]; bars: { year: number; value: number }[]; note: string; facts: { l: string; v: string }[]; where: string[] }
  ```

- **The products,** from the AddAsset board, word for word:
  - Investments: ssisa, lisa, gia, vct, eis, seis.
  - Cash and savings: cur, sav, fix, cisa, and pb (`later: 'Arrives in FAT-107'`).
  - Investment bonds: onb, offb.
  - Property: home, second, btl, hol, comm (use commercial), over.
  - Other assets: bus, car, art, oth (badge "New", `later: 'Arrives in FAT-107'`).
  - The presets carry only the type (wrapper, account type, tax, use) and the name, with no example values.
  - "Elsewhere" links: "A pension", to Pensions; "A mortgage, loan or card", to Liabilities. Their descriptions are as on the board.
- **The steps:**
  1. Product tiles; picking one goes to step 2.
  2. The type's form, with the product chip "`{group}` · `{label}`" and a "Change" button. Continue submits the form (`requestSubmit`); a valid form stores its values and moves on.
  3. Intro text per type, from the board's `s3`. Then the record's sub-cards with drafts:
     - sales, withdrawals, the property sale and transfers;
     - "Paying in" shows the Decision 3 note;
     - "Top-ups" isn't shown.
  4. One group per form section, with "Edit", showing every field's value ("—" when blank, Yes / No for switches). Then "`{n}` plans in scenarios", or "No plans in scenarios yet: add them now or later from the record."
- **"Save asset"** saves the asset, then each draft with the new id, then goes to the Assets page with the asset open. "Save and add another" does the same, then goes back to step 1.
- **The preview** is as on the board:
  - a card with the kind and owner, the name, the value or "Not yet valued", and the tags;
  - "Value if left alone": 9 bars, 2026 to 2066 in five-year steps, at its growth less charges, or the setting when blank (from `resolveYearConfig`, as `bondAllowanceTerms` does), with hover tips "2031/32 · £x";
  - the note "Illustrative: `{rate}`, before payments in, sales and transfers.";
  - facts per Decision 4;
  - "Where it will show", only the lines true today:
    - inv: "Assets: Cards, Table and Visual", "Year drill-down › Assets"
    - cash: "Assets: Cards, Table and Visual", "Year drill-down › Assets, Income (interest)"
    - bond: "Assets and the year drill-down", "Withdrawals in each scenario; chargeable gains with top-slicing"
    - prop: "Assets: Cards, Table and Visual", "Rent on Income can link to it", then "No capital gains tax on a sale while it’s the main home" or "Capital gains tax on a sale"

- [ ] **Step 1: Write the failing tests.**
  - Pure:
    - `checkRows` for a joint GIA lists Owner "Joint, Ann 50%";
    - `previewFor` cash at 3.5% on £10,000 has a 2066 bar of £39,593 (to the pound);
    - a blank growth uses the setting.
  - UI:
    - the products of later tickets are disabled;
    - "Stocks and shares ISA" goes to step 2 with "Account type" set;
    - Continue with a blank name stays on step 2 with the error;
    - step 3 "Add sale" in a second scenario, then "Save asset", calls `investments.save`, then `scenarioEvents.save` with the new id and that scenario;
    - a failing plan lands on Assets with the asset open and the message;
    - Back from step 4 to step 2 keeps the name.
- [ ] **Step 2: Run them, watch them fail.** Run: `pnpm vitest run tests/cashflowAddAsset.test.ts tests/cashflowAddAssetUi.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement** `addAsset.ts`, then AddAssetPage and the route.
- [ ] **Step 4: Run them, then the full suite.** Expected: PASS.
- [ ] **Step 5: Commit** `FAT-188: the Add asset page`

### Task 5: Liabilities on the facts layout

**Files:**
- Modify: `workspace/LiabilitiesPanel.tsx` (rewrite; the student loan form moves to `components/StudentLoanForm.tsx`)
- Modify: `WorkspacePage.tsx` (no SectionPage)
- Test: `tests/cashflowLiabilitiesUi.test.tsx`, `tests/studentLoanResults.test.tsx` (queries)

**Interfaces:**
- `StudentLoanForm({ formId, caseId, clientId, caseStartTaxYear, valuationDate, people: Person[], loan?, takenFor: (personId) => StudentLoanPlan[], onSave, onDone })`
- Header: "Import from a fact-find" (disabled); "Add liability".
- Tiles:
  - "Mortgage", "New: repayment, interest only, part and part", disabled, "Arrives in Phase 4";
  - "Loan or credit", "New: personal loan, car finance, credit card", disabled;
  - "Student loan", "Plan 1, 2, 4, 5 or postgraduate".
- Group "Student loans" with its balance total. Rows:
  - title: the plan label;
  - sub: "`{first name}` · repayments from `{year}`";
  - value: the balance.
- Form section "The loan", with the note "Repayments come from income each year and the balance is written off at the end of the term.":
  - Whose (pills; clients, plus anyone a loan names; fixed once saved);
  - Plan (Plan 1 / Plan 2 / Plan 4 / Plan 5 / Postgraduate; plans already held are disabled);
  - Balance (today's hint);
  - As at;
  - First repayment tax year (select, today's choices);
  - the switch "First loan before the cut-off date (Plan 1 or 4 rules)", shown for Plan 1 and 4, with today's hint.
- Panel: kicker "Liabilities · Student loan"; title "Edit: `{plan}`, `{name}`"; Delete with today's confirm.

- [ ] **Step 1: Update and add tests.** Cover:
  - the disabled tiles;
  - adding a Plan 2 loan;
  - a held plan is disabled;
  - the cut-off switch shows only for Plan 1 and 4;
  - editing and deleting.
- [ ] **Step 2: Run them, watch them fail.** Run: `pnpm vitest run tests/cashflowLiabilitiesUi.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the full suite, then `pnpm test:live` and `pnpm build`.** Expected: all pass; exit 0.
- [ ] **Step 5: Commit** `FAT-188: Liabilities on the facts layout`

### Final

- One Opus whole-branch review (`review-package`), with this plan's Review Focus. Fix Critical and Important findings by TDD; ledger the Minor ones.
- Check that the dev server returns 200 for the changed files. Then a checkpoint with the user, who tests the signed-in screens against the boards.
