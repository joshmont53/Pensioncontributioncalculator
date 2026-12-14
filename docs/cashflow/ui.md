# Look and components (FAT-150)

The style signed off in the FAT-149 mockups, in code.

## Tokens

`src/styles/theme.css` holds the colours, font (Geist, self-hosted), and the
panel and pop-up shadows as CSS variables, exposed to Tailwind as `text-ink`,
`text-ink-muted`, `bg-surface-muted`, `border-line`, `bg-brand`,
`bg-warn-soft`, `text-danger`, `bg-series-net`, `font-app` and so on. SVG
charts, which can't use classes, take the same values from `src/app/kit/tokens.ts`.
`tests/kit.test.tsx` fails if the two drift apart, and checks that text on
each status colour meets WCAG AA contrast.

Don't write hex colours in screens. The tax-band and drill-down palettes
(`TaxBandChart.tsx`, `YearDrillDown.tsx`) are the exception for now; FAT-154
brings them into line.

## Components

Import from `src/app/kit`, never from `components/ui` directly:

| Need | Use |
|---|---|
| Container | `Card`, `CardHeader`, or `cardClass` on a `<section>` |
| Actions | `Button` (`primary` for the one main action, `secondary` for the rest, `ghost`, `danger`, `link`) |
| Status or type label | `Badge` (`neutral`, `outline`, `brand`, `solid`, `warn`, `danger`, `info`) |
| Choose one of 2–4 | `SegmentedControl`; `SegmentedLinks` when each choice is a page |
| Tabs | `TabList` within a page; `TabLinks` when each tab is a page |
| Tables | `DataTable`, `Th`, `Td`, `Tr` (`num` right-aligns figures) |
| Headline number | `KeyFigure` |
| Loading, errors, nothing yet | `LoadingState`, `ErrorState`, `EmptyState`, `InlineError`, `Notice` |
| Forms | `Field`, `Input`, `Textarea`, `NativeSelect`, `Switch`, `Label` |
| Dialogs | `FormDialog`, `ConfirmDialog` |
| Editor panel | `SlideOver` (480px, from the right) |
| Short list of links or actions | `Menu`, `MenuLink`, `MenuItem`, `MenuNote` |

## The top bar (FAT-151)

Every page sits under `AppShell` (`src/app/layout`). Signed out, the bar shows
the logo, Tools and Sign in, so the calculators stay public. Signed in, it adds
Home, Clients, client search ("/" to jump to it) and the account menu (Adviser
settings, Sign out). The signed-in parts are in `src/app/cashflow/shell` and
load on demand, only for someone who has signed in before or is in the cash
flow area, so the public pages never download Supabase.

## The Clients table (FAT-152)

`/cash-flow` lists every household across the full page width: household,
reference, people (living clients with their ages today), current case
(not archived; active before draft, then the latest valuation date) with its
status, base scenario (and how many others), and last opened. Household,
current case and last opened sort (blanks always last); the filter matches
name or reference. The rules are in `src/app/cashflow/clientsTable.ts`.

"Last opened" is stored in Supabase (`client_opens`): opening a client, a
case or a scenario records it through `useMarkClientOpened`. The page loads
everything in five reads (`listAll` on people, cases and scenarios), not one
per household.

## The client workspace (FAT-153)

One screen per client (`src/app/cashflow/workspace`). It replaced the separate
client, case and scenario pages; their addresses still work:

| Address | Shows |
|---|---|
| `/cash-flow/clients/:id` | the current case's base scenario; a client with no case stays here |
| `/cash-flow/cases/:id` | that case's base scenario |
| `/cash-flow/cases/:id/scenarios/:id` | the scenario's chart (`/assumptions`, `/years/:year` as before) |
| `…/scenarios/:id/people`, `…/income`, `…/pensions`, `…/assets` | a fact section on a page of its own ("open in a new tab") |
| `/cash-flow/clients/:id/people` | People, for a client with no case yet |

The left sidebar has the household (its menu edits, archives and restores it),
the case switcher (switch, new, edit, clone, archive, restore), the case's
scenarios (each with a menu: rename, duplicate, make base, archive, restore),
the fact sections and Settings. It collapses; the choice is remembered in the
browser. Below `lg` it sits above the main area.

`?panel=people` (or `income`, `pensions`, `assets`, …) opens a section in the slide-over, so the
chart stays in view and updates when a change is saved. People and Income
edit in place: a row opens into its form. Sections for later phases open a
placeholder naming the phase (`workspace/sections.ts`).

The engine gets the household exactly as before: people who aren't archived,
clients first. Moving to another client or case keeps the page mounted, so
data loaded for the previous address is never used (`loadKey`).

## The scenario's main screen (FAT-154)

Laid out as in the prototype: the chart leads, with no life expectancy panel
or timeline table under it.

- **Header**: the scenario, its years and who it runs to, and the Money toggle
  (`?money=real`). See FAT-191 below.
- **Key figures**: the CashFlow board's four tiles (FAT-191).
- **Warnings**: what the engine left out or assumed, folded under a count.
- **Chart**: each client's age under every bar (a row per client, thinned on
  narrow screens), a line per client with their age at death and final year,
  and State Pension ages and final years marked along the bottom. Each bar is
  net income, then asset sales (aqua, FAT-89, FAT-90: capital, so outside gross
  and net income), then tax and NI. The sales are in the key, the tooltip and
  a table column only when the scenario has some.
- **Selected year**: clicking a bar (or a year in the figures table) selects it
  (`?year=2030`) and shows its money in (with "plus £X from asset sales"
  under it in a sale year), tax and NI, and cash reserves at the
  year end, with previous and next. *Full drill-down* opens `/years/:year`;
  the drill-down has previous and next beside its title, and *Back* returns
  with the year still selected.

Every figure comes from `yearSummary` and `chartRows` (`projection.ts`),
straight from the engine: today's money divides by the year's CPI index, and
nothing is rounded until it's shown.

Age at death is changed in the People panel ("In Model 2026", under each
client's details) or in Settings and assumptions. Both use the same box
(`AgeAtDeathForm`) and checks (`parseAgeAtDeath`).

## Settings and assumptions (FAT-155)

`…/scenarios/:id/assumptions`, laid out as in the Settings mockup.

- **Whose settings**: the sidebar's "Settings for" picks your defaults, the
  case or the scenario (`?level=defaults|scenario`; the case by default). A
  scenario uses the case's settings, which use yours, unless it overrides them.
  The account menu still opens your defaults on their own page
  (`/cash-flow/settings`), with the same tabs except Life expectancy.
- **Tabs**: Economic, Income tax, National Insurance, Other tax (every other
  tax group, each collapsible), Life expectancy and Overrides (with a count).
  `settingsTabs()` in `settings.ts` decides which group goes where; a test
  checks every group is on exactly one tab.
- **One year**: Economic lists each assumption's value for the year chosen,
  where it comes from, and Override. The tax tabs show a row per figure and a
  column per year (six from the year chosen), then "After that": the rule
  that applies next (`afterText`). Published figures are black, projected
  ones grey, overridden ones amber. Clicking a figure opens the override
  dialog set to "from that year".
- **Year by year**: the year grid, showing the open tab's groups.
- **Life expectancy**: a card per client (ONS figure, age at death used, final
  year, State Pension age) with the age-at-death box. Age at death is per case:
  it applies to every scenario in the case.
- **Overrides**: everything set at this level, with Edit and Remove and a
  link to the setting's tab, and what it inherits from the levels below.

## Home (FAT-156)

Signed in, `/` shows Home; signed out it stays the public calculator page.
Only a browser with a stored session loads the signed-in part (the same check
as the top bar), so public visitors don't download Supabase.

- **Recently opened**: the latest client from `client_opens` that is still
  listed, with its current case's base scenario: first-year income, tax and
  NI and net income, a small chart, and *Open cash flow*.
- **Needs attention**: clients whose projection has warnings (or couldn't be
  worked out), most first, each linking to its scenario.
- **Your book**: households, and their current cases by status. Assets under
  management and revenue are empty states until their data exists.
- **Reviews today**: an empty state until review dates exist.
- **Quick actions**: new client, find a client, adviser settings.

The projections run in the browser (`home.ts`) from read-only bulk reads
(`profiles`, `incomes` and `overrides` `listAll`), filtered to each case and
kept in the same order as the per-case reads, so Home's figures are exactly
the workspace's. No figure is made up.

## The calculators on one page (FAT-157)

`/pension-calculator` and `/student-loan-calculator` are single pages, laid out as
in the FAT-149 mockups:

- Inputs sit in a column on the left (`src/app/calculators/CalcLayout.tsx`), and
  results on the right update as you type. The old `/results` addresses redirect
  to the page.
- Every section of the old results pages is kept and open. The contribution
  planner, the comparison and the carry forward inputs start closed; the planner
  and the comparison sit at the top of the pension page, above the results.
- The student loan page starts in today's money. A switch gives future (nominal)
  amounts.
- The pension page keeps its detailed income and tax bands chart, with today's
  logic. FAT-158 brings it in line with the cash flow drill-down's chart later.

The figures are the same as before. `tests/fixtures/calculators-before` holds the
snapshots recorded against the old pages. For each recorded case, the result tests
check that every figure the old page showed (money, percentages and years) is still
on the new page. The tests then snapshot the new page.

## Pensions (FAT-63, FAT-64, FAT-65, FAT-67, FAT-68, FAT-69, FAT-70, FAT-82, FAT-160)

A fact section of its own (`?panel=pensions`, or `…/scenarios/:id/pensions` as a page): guaranteed pension income and defined contribution pots, each kind its own record, never an income type. *Add pension* offers State Pension, defined benefit schemes, annuities being paid and defined contribution pensions. Records are grouped by person: State Pension, then schemes, then annuities, then DC pots.

- **State Pension** (`StatePensionForm`), one per client per case. The form works out which State Pension applies from date of birth and sex, and shows State Pension age. New State Pension: a DWP forecast (£ a week and its date) or qualifying years (the date they're counted to, and "gets NI credits or pays voluntary contributions"), plus years to defer. Reached State Pension age before April 2016: the basic and additional amounts being paid. Dates default to the case's valuation date. Someone with no date of birth, or no sex recorded where it matters, is told what to add under People.
- **Defined benefit scheme** (`DbPensionForm`), any number per client. Scheme name, the pension a year at normal retirement age and its date, the age it's taken (years and months; blank for the normal retirement age), early and late retirement factors, revaluation and increases (CPI, RPI, a fixed rate or none, with an optional cap, suggested 2.5%), tax-free cash (none, the most allowed, or an amount, with the commutation factor), and optional survivor's pension and transfer value. *Already being paid* hides the start, factors, revaluation and tax-free cash.
- **Annuity being paid** (`AnnuityForm`), any number per client. Provider, the amount being paid a year and its date, increases (level by default; CPI or RPI with an optional cap, or a fixed rate), an end date for a fixed-term annuity, and the guarantee period and joint-life person and share (stored for Phase 8). Buying an annuity with a pension pot is a scenario decision (Phase 7), not entered here.
- **Defined contribution pension** (`DcPensionForm`), any number per client. Whose pension, provider or scheme, pension type (personal by default), the fund value and its date (defaulting to the case's valuation date; taken as the value on 6 April of the first tax year), how much of it is already crystallised (blank: none), and optional growth (blank: the pension fund return setting), charges (taken off after growth), protected tax-free cash (blank: the standard) and protected pension age (blank: the normal minimum pension age). The row reads "SIPP · £250,000 (1 June 2026), £40,000 crystallised · grows 6% a year · …". Stored as an asset (see data-model.md 4.4).
- **DC withdrawals (FAT-68).** Under each DC pot, *Withdrawals in <scenario>* lists the open scenario's plans (the base scenario's too), each a line such as "Drawdown from 60: crystallise the whole pot, then £20,000 a year to 75, rising with CPI", with Edit and Delete, and *Add withdrawal*. The form (`DcWithdrawalPlans`) has the type (drawdown, UFPLS, tax-free cash only, small pot lump sum (FAT-160): just an age, with a note on its tax and, for a personal pension, the lifetime count of 3), start age and, as the type needs, what to crystallise when it starts, the income or amount a year, an end age and increases. Ages are on 6 April. Deleting a pot says its withdrawals in every scenario go too.
- **Contributions (FAT-82).** Under each DC pot, *Contributions* lists the case's contributions into it (case facts, the same in every scenario), each a line such as "Salary sacrifice 5% of salary + employer 3% of salary · through NHS · every year · stops when the job does" or "Relief at source £400 a month net · 2027/28 onwards · rises 2% a year", with Edit and Delete, and *Add contribution*. The form (`PensionContributions`) has *How it's paid* (salary sacrifice, net pay, relief at source, employer only), *Through the employment* (required for the workplace methods; "Add the employment in Income first." when there's none), the client's part as *% of basic salary* (not the bonus) or *Amount (£)* (a relief at source amount *is* net or gross), an optional *Employer's contribution*, *Amounts are* monthly, annual or one-off, first and last year, and *How the amount increases*. A contribution through an employment stops when the employment does. An employment with contributions can't be deleted: Income says to remove or relink them under Pensions first. In the year drill-down, the employment row is pay after salary sacrifice, *Pension contributions paid* (what the client pays: net pay and relief at source net) comes off the surplus, the pot card shows each contribution paid in at the end of the year, and the relief card lists them; the audit lines say how each was relieved and note anything over the relief limit.
- **Pension allowances (FAT-69, FAT-70).** A client with a DC pot or a DB scheme not yet being paid has a *Pension allowances* row last in their group, reading "Standard allowances, none used yet" or, for example, "Fixed protection 2016, £25,000 of the LSA and £100,000 of the LSDBA used before · MPAA triggered 1 May 2022". It opens into `PensionAllowancesForm`: the Lump Sum Allowance and the Lump Sum and Death Benefit Allowance used before the case's first year (hints give the transitional rule: 25% of the lifetime allowance used before 6 April 2024), and the protection (none, fixed 2012/2014/2016, individual 2014/2016, primary, enhanced, other). Individual protection asks for the protected amount; primary, enhanced and other ask for both allowances from the certificate. *MPAA triggered on (optional)* is the date the money purchase annual allowance was triggered before the case (not before 6 April 2015); blank, the projection finds the trigger from the withdrawals, shown as a "Triggers the MPAA" event in the year drill-down. *Small pots already taken* (none to 3, FAT-160) counts personal-pension small pots taken before the case. Saved on the case profile, so it belongs to the case (cloned cases copy it), not a scenario.
- **Scenario choices (FAT-159).** With a scenario other than the base open, each State Pension and DB scheme (not one already being paid) shows a strip under its row: "In Retire early: deferred 2 years (default: not deferred)", with *Change for Retire early* (years to defer; or the age taken, months and tax-free cash) and *Use default*. The record's own values stay the default; the base scenario always uses them, and says where choices are made. Deleting a pension says its scenario choices go too. The projection adds a "Scenario choice" note in the first year.
- **On death**, a joint-life annuity or a DB survivor's pension gets a note in the person's final year: survivor income is paid from Phase 8.
- **Under Income**, each State Pension, DB scheme and annuity shows as a read-only row marked *From Pensions*, with when it's paid. Clicking it opens the record in Pensions (`&pension=<id>`).
- **In the year drill-down**, State Pension, DB pensions and annuities are income rows ("Income tax · pension, no NI") and part of non-savings income on the tax card. DB tax-free cash is a "Tax-free" row in its start year, shown in the tax-free part of the band bar. DC pots are not income: the Summary lists each pot's end-of-year value under the cash reserves (which don't include them), and the *Assets & liabilities* tab has a card per pot (start of year, growth, charges, any passed on at death, end of year, the crystallised and uncrystallised parts, and the date it can be drawn on). On a death the pot passes to the surviving client as an inherited pot (until Phase 8). DC withdrawals (FAT-68) are income rows: "DC pension" (taxed as pension income, no NI) and "Tax-free cash"; the pot card shows what was withdrawn at the start of the year and what moved into drawdown. Gross income on the Summary includes them, and what's saved or drawn is the cash reserves' only (the engine's household external income leaves pension withdrawals out, as they come from an asset).

How the engine works it out is in `packages/core/src/cashflow/statePension/income.ts`; the statutory rules (35 years for the full rate, 10 minimum, 52 weeks, deferral steps of 9 weeks, who gets the new State Pension) are data in `statePension/rules.ts`. DB pensions: `dbPension/income.ts`, with the HMRC figures (25%, 20 × pension) in `dbPension/rules.ts`. Annuities: `annuity/income.ts`, using the same increase rules. DC pots: `dcPension/fund.ts` (growth, charges, the minimum pension age) and `dcPension/withdrawals.ts` (crystallisation, UFPLS and drawdown), with the statutory quarters in `dcPension/rules.ts`. Lump sum allowances: `lumpSumAllowance/index.ts`, with the protections' figures in `lumpSumAllowance/rules.ts`.

## Contributions (FAT-83)

A fact section after Pensions (`?panel=contributions`, or `…/scenarios/:id/contributions` as a page), counted in the sidebar. Grouped by client:
- **Pension contributions**: read-only rows marked *From Pensions* ("Into Acme SIPP" and the contribution's summary). Clicking one opens its pot in Pensions, where they're edited (FAT-82).
- **Gift Aid donations**: each a line such as "Gift Aid £20 a month to Oxfam · every year · no increase", with Edit and Delete, and *Add Gift Aid donation*. The form (`GiftAidForm`) has *Charity*, *Amount paid (£)* (what the client gives), *Paid* (a month, a year, one-off), first and last year (or *Paid in* for a one-off), and *How the amount increases*. Stored in `contributions` with method `gift_aid`.

A note says how Gift Aid is treated: paid from the cash reserve; the charity claims basic rate tax; the bands are extended and adjusted net income reduced by the grossed up amount; a charge if too little tax is paid (ITA 2007 ss423, 424). ISA and other contributions join in Phase 4.

**In the year drill-down** (FAT-83; the relief display below is FAT-84): *Total outflows* includes Gift Aid donations ("Spending, Gift Aid donations and adviser fees" from FAT-100), also listed under *Outflows by category*. The tax card notes the extended basic rate band, why, and adjusted net income, and shows any *Gift Aid tax charge* in *Total income tax*. The *Tax relief on contributions* card lists each donation, grossed up. The band chart's edges are at the extended limits. Audit notes: *Gift Aid donations*, *Tax bands extended*, and the *Gift Aid tax charge* line.

### Relief display (FAT-84)

How much of the tax is relief on contributions, from the engine's `taxDetail.relief` (the tax with and without each contribution, in the order they apply: salary sacrifice and net pay off pay, then relief at source, then Gift Aid). Already in the tax figures, so shown for information.
- **Tax card** sections, before National Insurance: *Salary sacrifice* (salary given up, income tax saved, NI saved); *Net pay pension contributions* (taken from pay, income tax saved); *Pension relief (relief at source)* (paid by the client (net), basic rate tax added by the provider, gross contribution, basic rate band extended by, extra relief through self-assessment); *Gift Aid donations* (donations paid, basic rate tax claimed by the charity, gross Gift Aid, basic rate band extended by, extra relief through self-assessment). "Extra relief through self-assessment" is the higher and additional rate relief, including any personal allowance restored.
- **Tax relief on contributions** card: each client's *effective relief* on pension contributions, with what it's made of and as a % of what the client puts in (gross).
- **Band chart**: net pay contributions hatched (brown) after the income liable to tax (the dashed "Income liable to tax" marker, before the personal allowance, FAT-91 renamed it from "Taxable income"); pay given up by salary sacrifice hatched past the total (the bar is drawn to pay before the sacrifice); the parts of the basic and higher rate bands there only because of the extension hatched over the bands (green for relief at source, magenta for Gift Aid), with a tooltip giving the tax saved; and an arrow from adjusted net income to the income liable to tax labelled with the gross contributions ("£10,000 pension + £750 Gift Aid (gross)"). Legend entries appear only when used.

## Liabilities: student loans (FAT-86)

A fact section after Assets (`?panel=liabilities`, or `…/scenarios/:id/liabilities` as a page), counted in the sidebar (`workspace/LiabilitiesPanel.tsx`). Grouped by client, *Student loans* lists each loan as a line such as "Plan 2: £42,000 (5 April 2026), repaying from 2019/20", with Edit and Delete, and *Add student loan* (hidden once the client has a loan on every plan). The form has *Plan* (only plans the client doesn't already have), *Balance (£)*, *As at* (the case's valuation date by default), *Repayments due from* (tax years from when the plan began) and, for Plan 1 and Plan 4 only, *First loan taken out* (before or after the cut-off, which decides write-off at 65). Mortgages and other loans: see FAT-101 below.

**In the year drill-down**: the tax card has a *Student loans* section after National Insurance, with a row per plan ("Plan 2 (9%)", over its threshold) and *Student loan repayments*, noting whether they're through PAYE (each job on its own) or self-assessment. The grand total reads *Total tax, NI & student loans*, and the net income summary has a *Student loan repayments* line. The fuller display (balances, interest, write-off) is FAT-88.

**Balances (FAT-87)**: each loan's year is a note in the year view's events and notes, "Plan 2 balance £…", saying the opening balance, the interest and its rate (the blend of the two September rates, and for Plan 2 the income it's on), the repayment and the closing balance, or that it was repaid in full (the last repayment capped at what was owed, the rest refunded), written off (and why) or cancelled on death. The tax card row says "repaid in full (capped at what was owed)" in that year. The engine is `studentLoans/balance.ts`; each `PersonYear` carries `studentLoans` (the balances).

**Display (FAT-88)**: the *Assets & liabilities* tab has a card per loan still running, "Ann's Plan 2": *Start of year*, *Interest* (the year's rate; an info button's tooltip explains the blend: April to August at the rate set the September before, September to March at this September's, each marked published, projected from the RPI assumption, or from your settings; for Plan 2 the income-based scale and the year's income), *Repaid from income* (or when repayments start; or "capped at what was owed" and the refund), *Written off* / *Cancelled on death*, *End of year*, *Capital repaid* (repaid less interest, or *Balance grew by*), *Left* (% of the balance entered) and when it's written off and why. The tax card's *Student loans* section starts with *Income repaid on*: the pay from each job (PAYE), or total income, saying whether unearned income was included and any gross pension contributions taken off (self-assessment). Golden cases projection-060 to 066.

## Liabilities: mortgages, loans and credit (FAT-101)

As the FactLiabilities board. *Add liability* opens the panel with three tiles: *Mortgage* (greyed out, "Add the property under Assets first", until the case has a property), *Loan or credit* and *Student loan*. The list groups *Mortgages* ("Mortgage on 12 Elm Road", "Joint · repayment · 3.9% fixed to 2028 · ends 2036", tag "£1,159 a month"), *Loans and credit* ("Credit card", "Ann · cleared monthly"; a loan "Bob · car finance · 7.9% · ends 2029", tag "£350 a month") and *Student loans*, each with its total.

- **Mortgage** (`MortgageForm`): *The mortgage* (Lender or name, Secured on, Borrowers Ann / Bob / Joint, Balance, As at, Repayment type, Interest-only part for part and part, Term ends as a month); *Interest* (Rate now, Fixed until (optional), After that: Follow the base rate with *Margin over base rate*, or A set rate with *Rate*; Monthly payment (optional), "Blank: worked out from the rate and term"); *Overpayments and charges*, folded (Overpay a year, Early repayment charge, and *Offset savings*, a cash account: not on the board, the offset ruling). Below, *Changes in each scenario* (`LiabilityChanges`), scenario pills and *Add change*: Pay off / Overpay / Remortgage / Move with the home, Tax year, Amount (overpay), New rate (remortgage; not on the board), Paid from Cash / Investments by the draw order (paid from cash until Phase 6). Lines read "Pay off in 2036/37, from cash".
- **Loan or credit** (`LoanForm`): Type (Personal loan / Car finance / Credit card / Other), Name (blank: the type), Whose, Balance, As at, *Cleared every month* (credit cards; "Not projected as a debt"), Interest a year, Monthly payment, Ends (optional; what's left then is paid in one sum).
- **In the projection**: repayments, lump sums, final payments and early repayment charges come out of the borrowers' cash reserves (`household.debtRepayments`, part of outgoings); each year's schedule is `ProjectionYear.liabilities` with an audit line "Repayments: …". The year drill-down's *Outflows by category* has *Mortgage and loan repayments*; the balance sheet's owed and net worth include the debts ("Owed: mortgages and student loans"); the *Assets & liabilities* tab has a panel per debt, as the DrillAssets board (FAT-110). The Money out bar's *Spending* is all money out, as on the DrillSummary board.

## Mortgage interest and repayments as outgoings (FAT-102)

- **Section 24 from the mortgage**: a let property's finance costs are each year's interest on the mortgages secured on it (FAT-101), split by the owners' shares of the property. The property form's interim *Mortgage interest a year* (FAT-80) is gone, with its summary text.
- **Linked records** on a property (Assets panel and step 3 of Add asset), as the AddAsset board: "Rent from it: … on Income" and "A mortgage on it: Buy-to-let mortgage, on Liabilities" (Edit opens it on Liabilities, `?liability=`); with nothing linked, the board's prompts "Rent from it: add on Income (Rental), linked to this property" and "A mortgage on it: add on Liabilities, linked to this property".
- **Auto outgoings**: each debt's repayments in a year are made from the liability (`repaymentOutgoings` in `liabilities.ts`: description, who, *Debt repayment*, *Auto*, amount), never entered as spending, so editing the liability changes them. The Spending page's Visual *By category, this year* adds "Debt repayment *" and "Insurance premiums *" (FAT-104) with "* From the Liabilities and Protection tabs." (outside the spending totals, as on the board). The Outflow tab lists them one by one (FAT-105).
- **The drill-down's property card** (DrillAssets board, buy-to-let): *Mortgage* (the names and what's owed, or "No mortgage"), *Equity* (%), and for a let property *Mortgage interest* "20% credit (Section 24), not off the rent", or "an expense against the rent" for commercial property and land.

## Contributions with the ISA and pension allowance checks (FAT-103)

- **Contributions page**: six types in the board's order: Pension contribution, *ISA or general account*, Lifetime ISA payment, VCT, EIS or SEIS, *Bond top-up*, Gift Aid donation. Rows read "Into {plan}" with a summary ("Each year · 2026/27 to 2040/41 · rises with CPI · from cash"; "Monthly · £200 · only from surplus income · no end"; "One-off · 2027/28 · 20 segments") and the scenarios they're in, grouped by who pays with a *Joint* group. The side menu counts each row once.
- **ISA or general account** (`AccountPaymentForm`): Whose (the clients and Joint), Account (their ISAs, general and cash accounts; "A new account in this scenario…" opens Add asset with *new in this scenario* ticked and returns; "Add a new account on Assets…"), Amount, How often (Monthly / Each year / One-off), Paid from (Cash, each year / Only from surplus income, "Surplus only: pays in what is left after spending, up to this amount"), the ISA allowance note, *When and growth* (first and last tax year, increases None / CPI / Earnings / Fixed rate) and *In which scenarios*.
- **Bond top-up** (`BondTopUpForm`): Bond ("A new bond in this scenario…"), Premium, Segments (20), How often (One-off / Each year), When, In which scenarios.
- **People form**: *Brought forward from before* adds "Unused annual allowance {tax year}" for the 3 years before the case, blank for a year they weren't a member.
- **On each plan**: *Paying in, in each scenario* shows on cash accounts, ISAs, general accounts and bonds, with a link to Contributions.
- **Year drill-down**: the Summary's *Allowances used this year* has seven rings (Personal allowance, Basic-rate band, Savings allowance, CGT exempt amount, ISA allowance, Pension annual allowance or Pension (MPAA), Lump sum allowance), as wheels or a table ("Pension: MPAA"). The Income tab's *Annual allowances used this tax year* has an ISA card and a pension card (allowance, contributions this year, remaining, carry forward); the relief working adds *Annual allowance test* (the allowance or MPAA, contributions tested, carry forward, the charge). The Assets tab's *ISA allowance this year* has a bar per person and what made it up. The surplus and shortfall cards show *Payments into accounts* and *Bond top-ups* as their own rows.
- **In the projection**: payments are made at the end of the year (a GIA's base cost rises by them), over the ISA allowance stays in cash with a warning, top-ups on 6 April from cash; the annual allowance charge is in the tax, with an audit line.

## Assets: cash accounts (FAT-73)

- **The Assets section** (`workspace/AssetsPanel.tsx`) lists the case's cash accounts under *Cash*, with *Cash ISA* and *Joint* badges and a one-line summary (type, balance and date, rate or "the cash interest setting", how the interest is taxed, the owners). *Add cash account* and each row open `CashAccountForm` in place: provider or account name, account type, *Interest* (Taxable or Cash ISA (tax-free)), balance, as at (the case's valuation date by default), interest (% a year, optional: blank uses the cash interest setting), and the owner: one client, or *Joint* between the first two clients with the first client's share (50% by default). A cash ISA has one owner. The sidebar counts the accounts. Pension pots stay under Pensions; property is below (FAT-78), and general investment accounts (FAT-89) and stocks and shares ISAs (FAT-167); other investments come in Phase 5.
- **In the year drill-down**, each owner's share of the interest is an income row: "Savings interest" ("Income tax · savings, no NI") or "Cash ISA interest" ("Tax-free (cash ISA)"), saying a joint owner's share and the rate; the interest stays in the account. On the band bar, taxable interest sits after the other income, as it is taxed after it: its 0% parts (any personal allowance left, the starting rate for savings, the personal savings allowance) in pale sand, then the savings rates in deepening ochre, each with a hover tooltip; cash ISA interest is in the tax-free zone. The taper's effective rate (1.5 × the higher rate) is labelled only where non-savings income alone is in it. The tax card adds *Savings income tax* (the allowance, starting rate, personal savings allowance and savings band rows), with *Tax on non-savings income*, *Tax on savings* and *Total income tax*. The *Assets & liabilities* tab has a card per account (start of year, interest at its rate and where the rate came from, end of year, the owners). Gross income on the Summary includes the interest; what's saved or drawn is the cash reserves' only. The cash reserves earn interest too (FAT-109): a *Savings interest: cash reserve* income row, an *Interest* row on the reserve's card ("the cash interest setting, on the start of year"), and the Summary and Income tabs say the interest is kept in "the cash reserve" (or "cash accounts and the cash reserve"). On the main chart it is take-home income, not paid straight into plans.

## Property and rental income (FAT-78)

- **The Assets section** lists the case's properties under *Property*, above *Cash*, with *Joint* and *Let* badges, a one-line summary (use, value and date, its growth rate or "the property growth setting", what it was bought for, the owners and "(joint tenants)") and the names of any rent against it. *Add property* and each row open `PropertyForm` in place: name or address, use, value, as at (the valuation date by default), growth (% a year, optional: blank uses the property growth setting), the owner (one client, or *Joint* between the first two clients), *Held as* for a joint property (tenants in common, with the first client's share, or joint tenants, always 50/50), and the optional purchase price, date and costs (kept for capital gains tax on a sale, which comes later). A property with rent can't be deleted: the confirmation says so, and if confirmed the app says to delete the rent under Income first. The sidebar count includes properties. The form's interim *Mortgage interest a year* (FAT-80) was removed in FAT-102: the interest comes from the mortgage on Liabilities. Below the properties a *Finance costs brought forward (Section 24)* row ("Ann none · Bob £2,500") opens a form with a figure per client.
- **Rental income** is added under Income with the type *Rental*. A *Property* list takes the place of *Received by* (the only property is picked automatically; with none, the hint says to add it under Assets first); the rent goes to the property's owners in their shares. A new rental starts monthly and rising with *Rental growth* (offered only for rent); *One-off* isn't offered. Two more fields: void months a year (blank: the rental void months setting) and expenses a year. Rental incomes are listed together under *Rental income*, each saying its property, void months and expenses. *Rent given as* chooses *An amount (£)* or *A yield (% of the property’s value)* (FAT-163): with a yield, *Gross yield (% a year)* takes the place of the amount and *How often*, its hint shows the £ it gives on the property's current value, and *How it increases* becomes *How the expenses increase* (the rent follows the property's value). The list shows "5% gross yield on the property’s value · … · rises with the property’s value", and how the expenses rise. For a main residence, a *Room in my home (a lodger)* switch marks the rent for rent-a-room relief (FAT-79); the list then says "a room in the owners’ home (rent-a-room)".
- **In the year drill-down**, each owner's share of the profit (rent less voids and expenses) is a "Rental profit" row, "Income tax · property, no NI", named by property and description with a joint owner's share. Since FAT-79 it is property income, not part of non-savings income: on the band bar it comes after other non-savings income and before savings (any allowance set against it in pale terracotta, then the property rates in deepening terracotta, with an edge where it starts and a hover tooltip saying whether the property rates or the main rates applied). The tax card has a *Property income tax* section (allowance and band rows, *Tax on property income*); its note says the main rates apply in 2026/27 and the property rates (ITA 2007 s11CA) from 2027/28, when the rows read "Property basic rate (24%)" and so on. With finance costs, the section adds *Finance cost relief (Section 24, 20%)* with the reduction as a minus, the amount it was worked out on and which limit applied, and a note of any capping or carry-forward; *Total income tax* is after it (FAT-80). Rent the property allowance, rent-a-room relief or losses brought forward took out of tax is in the tax-free zone, listed in its tooltip. A loss shows as a note in the year's audit lines and is carried forward. The *Assets & liabilities* tab has a card per property (start of year, growth at its rate and where the rate came from, any share passed on at death, end of year, the owners).

## General investment accounts and sales (FAT-89)

- **The Assets section** lists the case's GIAs under *Investments*, with *GIA* and *Joint* badges and a one-line summary (value and date, base cost, its growth rate or "the investment return setting", the yield and whether it's reinvested or paid out, charges, the owners). *Add investment account* and each row open `InvestmentForm` in place: provider or account name, the owner (one client, or *Joint* with the first client's share), value, as at (the valuation date by default), base cost, growth (% a year, optional: a total return), charges (optional), yield (optional) and *Income* (Reinvested or Paid out). Deleting one deletes its sales in every scenario (the confirmation says so). The sidebar count includes investments.
- **Sales** belong to the open scenario, as DC withdrawals do: under each investment, *Sales in {scenario}* lists them ("Sell £12,000 a year, 2027/28 to 2030/31, rising with CPI", "Sell everything in 2030/31") with *Add sale*, *Edit* and *Delete*. The sale form has *Sell* (An amount or Everything), the first tax year, and for an amount the last tax year (*Once only* by default), both dropdowns of the case's tax years labelled with each owner's age on 6 April ("2030/31 · Ann 60, Bob 62"; owners without a date of birth are left out), the amount and *Increases* (None, CPI or a fixed rate).
- **In the year drill-down**, each owner's share of the yield is an income row, "Dividends (investments)", "Income tax · dividends, no NI", saying a joint owner's share, the yield and whether it's reinvested; it is taxed with other dividends. The *Assets & liabilities* tab has a card per investment: start of year, each sale with the cost it took and its gain or loss, growth (the rate and where it came from, the yield included), charges, income paid out, end of year, the base cost (start, plus reinvested income) and the owners. Sale proceeds show as transfers into the cash reserves. Capital gains tax on the gains comes with FAT-91.
- **Asset sales in the income sources** (`capitalSourceRows`): under *Total gross income*, a section *Asset sales · capital, not income* has a row per owner per sale ("Investment sale" or "Property sale", the account or property with a joint owner's share, the proceeds after any sale costs, a *Capital gains tax* pill in the prototype's amber, and "Gain £2,000 (cost £8,000)", "Loss …", or for a property with relief "Gain £40,000 less private residence relief £30,000 (75%) = £10,000 (cost £170,000)"), then *Total from asset sales* and a note that proceeds aren't income. They're never part of gross income, the tax cards or the band bar. FAT-91 adds the CGT itself and the annual exempt amount used (below).
- **Stocks and shares ISAs (FAT-167)**: `InvestmentForm` starts with *Account type* (General investment account or Stocks and shares ISA; can't be changed once saved). For an ISA there's no base cost and no *Joint* owner ("An ISA has one owner"). The Assets row has an *ISA* badge, the label "{name} ISA" and "tax-free" in place of the base cost. In the year drill-down the yield is an *ISA income* row with a *Tax-free (ISA)* pill; a sale is an *ISA sale* row in the capital section with a *Tax-free (ISA)* pill and no gain; the card is "{name} (stocks and shares ISA)", with sales noted "tax-free, no capital gain" and no base cost row.
- **Lifetime ISAs (FAT-97)**: *Account type* has a third option, Lifetime ISA (one owner, no base cost, as an ISA). The Assets row has a *LISA* badge, the label "{name} Lifetime ISA" and "tax-free, with a bonus on payments in". A sale has a *Reason* (First home, Terminal illness, Other), with notes on the charge and the bonus built from the settings; the row summary adds "(first home)" or "(terminal illness)". Under *Contributions* each client has a "{name}'s Lifetime ISA payments" group: *Add Lifetime ISA payment for {name}* opens the amount form with a *Lifetime ISA* select ("None. Add a Lifetime ISA under Assets first." when there isn't one); rows read "Lifetime ISA payment £X a year" and "Into {name}". In the year drill-down the card is "{name} (Lifetime ISA)" with *Paid in* and *Government bonus* rows; a sale is a *LISA withdrawal* row noting the charge or "no withdrawal charge"; the tax card has a *Lifetime ISA withdrawal charge* section (and a combined line for a couple). The chart's tooltip and table show *Lifetime ISA charge* as its own line, stacked with CGT on the bar; the scenario overview's *Tax and NI* adds "plus £X Lifetime ISA withdrawal charge". In the year view's *Summary* and *Cash* tabs, *Lifetime ISA payments* and the *Lifetime ISA withdrawal charge* are their own rows (not in *Pension contributions paid*) and come off the surplus. Each payment row, and the payment form as you pick its years, says when the holder's age (on 6 April, the 18 and 50 settings at the case's first year) stops payments going in: "None of these payments will be paid in: Ann is 53 on 6 April 2026, …" in red, or "Only the payments from 2026/27 to 2028/29 will be paid in: …" (`lisaAgeNote`).
- **VCT, EIS and SEIS (FAT-98)**: *Account type* has VCT, EIS and SEIS (one owner, no base cost), with the hint "{rate}% income tax relief on up to £{limit} a year, kept if held {n} years." from the settings. The Assets row has a *VCT*, *EIS* or *SEIS* badge, the label "{name} VCT" (etc.), and "{n} subscriptions, £{total}" (or "no subscriptions recorded") with "tax-free dividends" (VCT) or "dividends taxed". Under it, a "Subscriptions to {name}" group lists the existing subscriptions, for the case: *Add subscription* asks *Date subscribed* (on or before the value's date), *Amount*, *Relief rate (%)* (blank: no relief; the setting's rate by default), *Relief given (£, optional)* and *Tax year claimed*; rows read "15 January 2025 · £10,000 · 30% relief, £3,000 claimed 2024/25 · clock ends 15 January 2030" or "… · no relief". A "New subscriptions to {name} in {scenario}" group has *Add new subscription* (amount, first and last tax year, increases, and for EIS and SEIS *Carry back to the previous year*); rows read "Subscribe £20,000 in 2026/27" or "Subscribe £10,000 a year, 2027/28 to 2030/31, rising 3% a year · carried back". Sales use the usual sale form, with a note on clawback and the exemption. In the year drill-down the card is "{name} (VCT)" with a *Subscribed* row and each sale's note: "relief withdrawn £X" or "no relief withdrawn", then "exempt", "chargeable gain £X" or "loss £X". The tax card has a *Venture capital relief* section (*VCT relief*, *EIS relief*, *SEIS relief*, with "(carried back from {year})", "capped at the £X of tax due" and any over the limit) and a *Relief withdrawn* row. In the *Summary* and *Cash* tabs, *VCT, EIS and SEIS subscriptions* is its own row (not in *Pension contributions paid*) and comes off the surplus.

## Investment bonds and withdrawals (FAT-93)

- **The Assets section** lists the case's bonds under *Investment bonds*, with *Onshore bond* or *Offshore bond* and *Joint* badges and a one-line summary (value and date, when it started, the premiums and segments, any withdrawals to date and gains already taxed, the growth rate or "the investment return setting", charges, the owners). *Add investment bond* and each row open `BondForm` in place: provider or policy name, *Type*, the owner (one client, or *Joint* with the first client's share; the owners are the lives assured), value, as at, growth and charges (optional), *Premiums paid* (a row per premium: paid on, amount, segments, with *Add a top-up* and *Remove*), and *Before the valuation date*: withdrawals to date, gains already taxed and the withdrawal allowance available from the provider's statement (all optional). The allowance wording and the default withdrawal rate follow the `bonds.allowanceRate` and `bonds.allowanceYears` settings for the case's first year. Deleting a bond deletes its withdrawals in every scenario (the confirmation says so).
- **Withdrawals** belong to the open scenario: under each bond, *Withdrawals in {scenario}* lists them ("Withdraw 5% of the premiums a year, 2027/28 to 2046/47", "Withdraw £10,000 in 2030/31") with *Add withdrawal*, *Edit* and *Delete*. The form has *Withdraw* (A share of the premiums, the default at 5%, or An amount), the first and last tax years (dropdowns with the owners' ages on 6 April), and for an amount, *Increases* (None, CPI or a fixed rate).
- **In the year drill-down**, the *Assets & liabilities* tab has a card per bond: start of year, any payout after the last owner's death, each withdrawal (6 April; "asked for, all there was" when capped), growth, charges, end of year, then the allowance: brought forward, added, used, any excess over it ("a chargeable event gain at the end of the policy year") and carried forward, the premiums, withdrawals to date and the owners, with the policy year's dates and the allowance still to come.
- **Income sources**: bond withdrawals join the capital section, *Asset sales and withdrawals · capital, not income*: a row per owner per withdrawal ("Bond withdrawal", the bond with a joint owner's share, the amount, a *Chargeable event* pill, and "Within the 5% allowance: no tax now" or the excess over it). The total becomes *Total from asset sales and withdrawals*.
- **Chart**: withdrawals are stacked with asset sales, outside gross and net; when there are any, the segment, key and table column say *Asset sales and withdrawals*.

- **FAT-94**: the withdrawal form adds *Everything (surrender the bond)* (one *Tax year*, no last year or method) and *How* (*Across all the segments* or *By cashing in whole segments*), with a note on how each is taxed. Summaries add ", cashing in whole segments" or read "Surrender everything in 2035/36". The bond card names each row (*Withdrawn*, *Segments cashed in* with how many, *Surrendered*) and adds a *Chargeable event gain* row per event with its working ("surrender: £150,000 + £20,000 withdrawn before − £100,000 premiums − £0 earlier gains", or for an excess the withdrawals and the allowance); the allowance rows are left out once it's surrendered, and *Premiums* says how many segments are held of those bought. In the income sources, a withdrawal row's note gives that owner's gain on it.
- **FAT-95**: the year drill-down's *Total tax liability* card adds an *Investment bond gains* section per person: the gains, the allowance, starting rate and savings allowance used, each savings band, *Tax on the gains*, *Top-slicing relief* (with the annual equivalent), any *Deficiency relief*, *Tax treated as paid* (onshore, at the savings basic rate; says when part of it isn't used) or *No tax treated as paid* (offshore), and *Income tax from the gains* (what they add, shown as a minus when the reliefs reach tax on other income). *Total income tax* includes it. The income sources and the bond notes now say the gains are taxed as income.
- **FAT-96**: the bond card in the year drill-down (Assets & liabilities) adds a *5% allowance over the bond's life* tracker (a bar and key: *Withdrawn so far*, *Available now*, *Still to come*; together the premiums held × the rate × the years) and a *Gain if cashed in at the end of the year* table (one segment, half of them and all: value, premiums and the s491 gain), both left out once the bond is surrendered or paid out. The tax card's *Investment bond gains* section lists *Onshore bond gains* and *Offshore bond gains* separately.

## Property sales and private residence relief (FAT-90)

- **The property form** adds *Capital improvements (£, optional)* beside the purchase details, and a *Lived in as the main home (optional)* fieldset: a from and to date per period (to blank: to the sale), *Remove*, and *Add a period*. Errors (overlaps, before the purchase date, no purchase date) show under it. The summary adds "£15,000 of improvements" and "lived in 6 April 2016 to 6 April 2021".
- **Sales** belong to the open scenario: under each property, *Sale in {scenario}* shows "Not sold: it’s kept throughout." with *Add sale*, or the sale ("Sell in 2030/31 at its projected value, with sale costs at the setting") with *Edit* and *Delete*. *Add sale* is disabled until the property has a purchase price, and says why. The form has the *Tax year* (a dropdown with the owners' ages, as for investment sales), *Price (£, optional)* and *Sale costs (% of the price, optional)*. Deleting a property with sales says they go too.
- **In the year drill-down**, the *Assets & liabilities* card shows, in place of growth: *Sold* (at the price entered or its projected value), *Sale costs*, *To the owners’ cash*, *Base cost*, the gain or loss, *Private residence relief* (the share and "N days lived in + N days of the final period, of N owned", or "main home throughout") and *Chargeable gain* or *Allowable loss*. Without a purchase price, the base cost is "—" and no gain is worked out.

## Capital gains tax (FAT-91)

- **Chart**: in a year with CGT the tax segment is *Tax, NI and CGT* and the sales segment *Asset sales after CGT (capital)*, so a bar is still income plus proceeds. The tooltip lists the CGT on its own line and the proceeds after it; the figures table gets a *Capital gains tax* column. The selected-year panel's *Tax and NI* adds "plus £X capital gains tax".
- **Income sources**: each sale row's note adds the exempt amount and the CGT on that gain ("Gain £74,000 (cost £220,000); £3,000 of the annual exempt amount; CGT £14,778"), shared out by the gains; under the total, a row per person, "Ann’s capital gains tax", with the exempt amount used and left and any losses carried forward.
- **Tax card**: after *Total tax & NI*, a *Capital gains tax* section: gains, this year's losses, losses brought forward (used of available), the annual exempt amount (used of), taxable gains, *Basic rate (18%)* on the band left after income and *Higher rate (24%)*, the total and losses carried forward. Under *Combined tax liability*, *Combined capital gains tax*. CGT is kept out of *Total tax & NI* and net income.
- **Surplus**: the Summary and Tax tabs' surplus cards take *Capital gains tax* off, as it's paid from the cash reserve.
- **Assets & liabilities tab**: an asset that was nil all year, with nothing moving through it (sold or used up in an earlier year), gets no card; a line above the cards names them. In the year it reaches nil it still shows.
- **Assets**: with properties or investments, a *Capital gains* section has *Capital losses brought forward* ("Ann £12,000 · Bob none"), opening a figure per client (`BroughtForwardForm`, shared with the Section 24 figure).

## The cash flow page on the CashFlow board (FAT-191)

- **Header**: "Base" with the line "2026/27 to 2070/71 · Ann to 90, Bob to 85"
  (first to last projected year, each client's age at death), and the Money
  toggle. The case's name, status, valuation date and where it was cloned from
  are in the case menu in the sidebar, not under the heading; Settings and
  assumptions keeps them.
- **Key figures** (`ScenarioKpis`, figures from `scenarioHeadlines` in
  `yearSummary.ts`), each in today's money when that's chosen:
  - *Shortfall starts*: the first tax year with a shortfall nothing could fund,
    in red, with "Ann aged 75, when liquid savings run out"; else *Never*,
    "Spending covered every year".
  - *Net worth today*: the first year's opening balance sheet (every asset,
    the home included, less what's owed), "Including the home, after the mortgage".
  - *Peak liquid savings*: the most held at any year end in pensions, bonds,
    ISAs, general accounts and cash (everything but property), as £412k or
    £1.2m, "Pensions, investments and cash".
  - *IHT at second death*: *Not yet*, "Estates and inheritance tax arrive in Phase 8".
- **Rulings**, where the board shows something the engine can't give yet:
  - *Last run …* is left out: the projection is worked out afresh each time
    the page opens, so there's no run to date.
  - The *Cash flow / Net assets* switch waits for the net assets chart (FAT-111).
  - The stress-test chips, *Show IHT estimate* and *Run Monte Carlo* wait for
    Phase 8 (FAT-181 and the stress tests); the chart's goal marks and *Goals in
    this scenario* wait for goals (FAT-180); the assistant button for its own story.
  - The bars stay net income, sales, gifts and payouts, and tax (FAT-154): the
    board's split by earnings, pension income, State Pension and other income,
    *Drawn from savings*, *Shortfall, not funded* and the *Spending and tax* line
    need spending (Phase 4). They change then.
- **The facts check**: every row of the FactCoverage board, against the app, is
  in `docs/cashflow/fact-coverage.md`.

## Dividends in the year drill-down (FAT-76)

- Company dividends are income rows with the treatment "Income tax · dividends, no NI" (a violet pill).
- On the band bar they come after savings interest, as they are taxed after all other income: any personal allowance set against them and the dividend allowance at 0% (pale lilac), then the dividend ordinary, upper and additional rates in deepening violet, each with a hover tooltip, and a violet edge where they start. Band-edge ticks follow taxable income, so with a tapered allowance the higher rate tick moves down (e.g. £43,985 on £12,570 salary + £100,000 dividends). The taper's effective rate isn't labelled when dividends are in it.
- The tax card adds *Dividend income tax* (personal allowance, dividend allowance and dividend rate rows) with *Tax on dividends*, then *Total income tax* over all three. When part of the allowance is set against savings or dividends, the non-savings section says how much was used where, and cites ITA 2007 s25 where that gives less tax than the usual order.

## Plans a scenario creates (FAT-172)

- *Add defined contribution pension*, *Add cash account*, *Add investment account* and *Add investment bond* have a switch, "A new plan in {scenario} (its money comes from transfers)". Ticked, the value fields are hidden (fund value, as at and crystallised; balance; value, as at and base cost; a bond's value, premiums and history) and saved as nil, and *Account type* leaves out VCT, EIS and SEIS. Editing such a plan shows the switch ticked and read-only. Its row has a *New in {scenario}* badge; other scenarios don't list it, count it, or project it. A bond with no premiums reads "no premiums: its money comes from transfers". Contributions can be added under a scenario's own pension as under any other.

## Pension transfers (FAT-173)

- **Under each DC pension**, in every scenario, a *Transfers in {scenario}* group lists the pot's transfers out ("Transfer everything to New SIPP in 2027/28 · exit charge 2% · adviser fee £1,500 from cash · 3 months out of the market · contributions follow") with *Edit* and *Delete*, and *Add transfer*. The form: *To* (the holder's other pensions this scenario sees, existing ones and plans new in it, marked "(new in {scenario})"), *Tax year* (with their age), *Transfer* (Everything or An amount), *Exit charge* and *Adviser fee* (None, a percentage or an amount), *Fee paid from* (The transfer or Cash), *Months out of the market* (0–12), *Contributions follow the money* (Everything only, on by default) and *Block transfer* (only for everything into a new plan from a pot with protected tax-free cash or pension age). With no other pot, the group says to add one first.
- **The DC pension form** has a *Guaranteed annuity rate* switch; the row summary adds "guaranteed annuity rate".
- **In the year drill-down**, a pot's card has a *Transferred out to {pot}* row (with "£X exit charge and £Y adviser fee taken from it", or "paid from cash") and a *Transferred in from {pot}* row (with the months out of the market); *Inherited* and *Passes on at death* show only what isn't a transfer. On the Summary, *Outflows by category* lists *Adviser fees* paid from cash apart from *Gift Aid donations*, and the *Total outflows* note names both.
- Deleting a pension says it removes "its withdrawals and transfers in every scenario".

## Investment transfers (FAT-174)

- **Under each investment** (not a VCT, EIS or SEIS) **and each cash ISA**, in every scenario, the same *Transfers in {scenario}* group as a pension's. *To* lists only the plans the move is allowed into, existing or new in the scenario: the owner's ISAs and cash ISAs, GIAs with the same owners, and for a Lifetime ISA its holder's Lifetime ISAs and ISAs. A GIA to a GIA adds *Method* (In specie or In cash). There's no *Contributions follow the money* or *Block transfer*. Into an ISA from a GIA (Bed and ISA), *Transfer* offers *The rest of the ISA allowance* or *An amount*, which is what goes into the ISA. The summary reads "Bed and ISA £20,000 to Vanguard ISA in 2026/27", and a GIA to GIA move adds "· in specie" or "· in cash".
- **In the year drill-down**, the investment and cash account cards have *Transferred out to {plan}* (with "Bed and ISA: £8,000 gain", "sold and moved in cash: …" and the charges taken), a Bed and ISA's *Sold for the capital gains tax* row (the end-of-year sale that pays its tax) and *Transferred in from {plan}* rows; *Passes on at death* shows only what isn't a transfer.

## Cash and bond transfers (FAT-175)

- **Under every cash account**, not only cash ISAs, the *Transfers in {scenario}* group. From an ordinary account *To* lists the owner's ISAs and cash ISAs and the ordinary accounts with the same owners. Into an ISA, *Transfer* offers *The rest of the ISA allowance* or *An amount*, which is what goes into the ISA. The summary reads "Pay £15,000 into Vanguard ISA in 2026/27".
- **Under each bond**, after its withdrawals, the same group. *To* lists bonds with the same owners (a surrender) and the other client's bonds new in the scenario with no premiums, labelled "Bob bond (assign to Bob)". There's no *Transfer* choice: a bond always moves whole. A surrender adds *Segments bought* (blank: as many as were held). An assignment has no *Exit charge*, *Months out of the market* or *Fee paid from* (the fee comes from cash). The summaries read "Surrender to move to New bond in 2027/28 · 20 segments" and "Assign to Bob bond in 2027/28".
- **In the year drill-down**, the bond card has *Surrendered to move to {bond}* (a chargeable event, with the exit charge and what's paid in) and *Premium from {bond}* (the new premium and its segments), or *Assigned to {bond}* and *Assigned from {bond}*; the surrender isn't shown again as a withdrawal and *Passes on at death* leaves the moves out. Cash paid into an ISA reads *Paid into {ISA}* and *Paid in from {account}*.

## Bed and SIPP (FAT-177)

- **Under a GIA**, *To* also lists its holders' DC pensions, existing or new in the scenario, labelled "Aviva SIPP (new in Move, Bed and SIPP)". *Transfer* offers *The most that gets tax relief* or *An amount*, the net contribution ("The net contribution: the provider adds basic rate tax…"). The summary reads "Bed and SIPP £8,000 net into Aviva SIPP in 2026/27".
- **In the year drill-down**, the GIA card has *Bed and SIPP into {pension}* (with the gain) and, if it paid the tax, *Sold for the capital gains tax*. Every pension card now has a *Contributions* row, and the contributions list names it: "Aviva SIPP, Bed and SIPP from Share portfolio".

## Gifts, inheritances and protection payouts (FAT-99)

- **The income form** offers *Gift received*, *Inheritance received* and *Protection payout*, each with "Not income: shown apart on the chart and paid into the cash reserve." The payout's hint adds that group income protection through payroll is taxable, so goes in as *Other taxable income*; both *Other* types say "Confirm the tax treatment with the client."
- **The chart** stacks a violet band, *Gifts, inheritances and payouts*, between the asset sales and the tax, with a key entry "(not income)", a tooltip row and note, and a table column, only when a year has one. The selected year's *Money in* reads "Gross income, plus £X of gifts, inheritances and payouts".
- **In the year drill-down**, the *Summary* card has a *Gifts, inheritances and payouts* row ("not income") under *Net income*, counted in the surplus; the Surplus box says "plus gifts, inheritances and payouts". The income sources table lists them apart under *Inflows · not income*, each "Tax-free · Into the cash reserve", with *Total inflows*; *Total gross income* leaves them out.
- **Scottish clients**: one warning for the case in the warnings tray, "Scottish income tax isn’t calculated yet (planned for FAT-36)…", as well as each year's tax notes.

## Protection (FAT-104)

Boards Protection and FactProtection; rulings in `docs/superpowers/plans/2026-12-13-protection.md`.

- **The page** (`ProtectionPanel`): "Premiums go into spending automatically. Payouts happen in the year of the death or claim." Import (greyed), the view switch *Cards / Table / Timeline* (`facts.protection`) and *Add policy*. **Cards** is the FactProtection list: *Policies* with the premiums a month ("£95 a month"), each row its generated title ("Bob’s mortgage life cover"), a line such as "Decreasing term · falls with the mortgage · ends 2036 · in trust", the cover and the premium tag. **Table**: Policy, Lives, Cover, Term, Premium, Trust (the board's green *In trust* or grey *Not in trust*) and *Premiums, total*. **Timeline**: a lane per policy over 20 years from the case's first year, ticks every 5; a decreasing policy is a falling triangle; a lump sum's height is set against the largest lump sum, an income at 60%; the legend and "Gap: no life cover on {name} at any point." for each client no life cover or family income benefit covers. *If something happened this year* names Phase 8. The sidebar counts the policies.
- **The panel** (`ProtectionForm`): type tiles (Life cover, Family income benefit, Critical illness, Income protection); the board's sections Cover, Premium and (life cover, family income benefit) Trust and payout, with its pills. Added beyond the board: *Through a job* (every type; premiums only in years the job pays), *Times salary* (life cover through a job), *Mortgage* (falls with the mortgage), *Rate* for "A set rate", and *Policy ends at age* for a 1- or 2-year benefit period. Life cover has *Changes in each scenario* (`ProtectionChanges`: Stop paying from / Take out from, and a tax year); critical illness shows *Claims to test, in each scenario* with its note, which arrives in Phase 8.
- **Premiums as Auto outgoings**: Spending's Visual adds "Insurance premiums *" for this year; the drill-down's *Outflows by category* adds *Insurance premiums*, and *Total outflows* names them.

### Outflow tab and the main chart (FAT-105)

Boards DrillOutflow and CashFlow; rulings in `docs/superpowers/plans/2026-12-13-outflow.md`. Figures in `outflow.ts`.

- **Outflows this tax year** (`OutflowTab`, view `drill.outflow`): a row per spending item (*Essential* or *Discretionary*), then the *Auto* rows, made from other tabs: each debt's repayments, each policy's premium, Gift Aid donations and adviser fees paid from cash. **Table**: Who, Category, Description, Type, Amount, then *Total outflows* (*Total spending* with spending only), which is the Summary's. **Cards**: grouped Essential, Discretionary and Auto with totals. **Visual**: blocks sized by amount, coloured by type.
- **Essential against discretionary**: the bar, the two figures and "If money ran short, the discretionary £X is what could be cut first."
- **Debt and commitments**: what's owed at the end of the year and any debt paid off; the next two one-off spending items; this year's premiums and policies last paid earlier.
- **Made by the model this year**: cash used from and surplus saved to each cash reserve, any shortfall not funded, and each person's income tax, NI, student loan repayments, CGT and Lifetime ISA charge, with from, to and why.
- **By category**: spending by category, then *Debt, premiums, contributions* (always shown).
- **The main chart**: each bar is money in: take-home income (net income less what goes straight into plans: net pay pension contributions, and interest and income left in their accounts; the hover card shows both), tax and NI with CGT, sales and withdrawals after CGT, gifts, inheritances and payouts, and what was *Drawn from cash savings* (slate, `color.seriesCash`; how far the cash reserves fell over the year). Only the shortfall nothing could fund is red, on top (`ChartRow.unfunded`). *Spending and tax* is a line, flat across each column. *Simple / Detailed* (Detailed first) draw the same bars (`barRow`): Simple shows money in as one blue block, Detailed splits it in the hover card's colours; the hover card is detailed in both. Only the cash reserves are drawn on automatically; cash accounts, ISAs, general accounts and pensions wait for Phase 6's funding order. The y-axis starts at £0 and no bar goes below it: tax beyond income (a bond's gain when it ends on a death) is paid from that year's proceeds, and a bond paid out on a death counts with that year's withdrawals; the hover card and *Show figures as a table* have them too (`ChartRow.spendingAndTax`, `drawn`, `unfunded`).

## Other assets and Premium Bonds (FAT-107)

- **Add asset**: the last five tiles are live. *Business*, *Car*, *Art and collectables* and *Something else* open `OtherAssetForm`, as the AddAsset board's "other" form: *The asset* (Name; Category pills Business / Car / Art and collectables / Other; Value; Valued at; Growth a year, optional, "Negative for things that lose value"; *Project its value*, "Off: held at today’s value") and *Ownership and inheritance tax* (Owner, Ann's share when joint, *Business relief applies* for a business). Two fields beyond the board, approved 13 December 2026: *Base cost* (optional, for capital gains tax) and, for art and other assets, *A wasting asset (a life of 50 years or less)*. A business tile starts projected, its blank growth being the business growth setting; any other asset projected needs a rate.
- Step 3 is *Sale in each scenario* (`OtherAssetSale`): Tax year, Price ("Its value then") and Sale costs, with the board's note "New. Capital gains tax applies unless it is a wasting asset or a car." and a line on how this asset's sale is taxed. The preview's tags are the category and *Projected* or *Held at value*; "Where it will show" lists Assets and "Not drawn on in a shortfall unless a sale is planned" (not the board's inheritance tax line, which waits for Phase 8, as for the other types).
- *Premium Bonds* opens the cash form with the third Tax pill, *Tax-free (Premium Bonds)*: one owner, the prize rate as the interest.
- **Assets**: other assets are a group of their own, *Other* (grey in the Visual), type *Other asset*; the line reads e.g. "Car · held at value" or "Business · 5% a year · business relief". A planned sale shows as a tag ("Base: Sell in 2030/31 at its value then"). Deleting one deletes its sales.
- **Year drill-down**: *Assets & liabilities* has an *Other assets* card per asset (as the DrillAssets board): growth (or "held at its value"), a sale's price, costs, the money to the owners' cash and its capital gains tax (exempt, chattels relief, or the gain), business relief, "Drawn in a shortfall: No: only a planned sale", and the owner. Premium Bonds prizes are an income row, "Premium Bonds prizes" ("Tax-free (Premium Bonds)"), in the tax-free zone of the band bar.

## Risk levels (FAT-171)

- **Settings › Economic assumptions** has a *Risk levels* table: each level's name and its return a year, 2% (1, Very cautious) to 8% (7, Very adventurous), editable with per-year overrides like every rate. The investment return setting is now *Investment bond return*, for bonds only. (The board's volatility column comes with Monte Carlo, FAT-181.)
- **Investment and DC pension forms** (FactAssets, AddAsset and FactPensions boards): *Risk level* pills 1 to 7 (4 by default) start *Growth, charges and income* (investments) and *Growth, charges and risk* (pensions). Under the pills, the chosen level's rate in the case's first year and where it's set: "4, Balanced: grows 5% a year before charges (Settings and assumptions › Risk levels). A growth rate below overrides it."; with the plan's own rate, "4, Balanced would grow 5% a year; this plan uses its own growth rate below." A blank growth's placeholder is "From risk level 4: 5%" on both forms (the investment board's has no rate; added at the adviser's request, 14 December 2026). When the level is above the owner's attitude a note says so: "Risk 5 is above Ann’s attitude to risk (4, Balanced): the plan will be flagged on Assets." (the board says "the client’s"; we name the owner, since each client has their own). Add asset starts a stocks and shares ISA at 5 and a VCT, EIS or SEIS at 7, as the board's presets; its preview tags the plan *Risk N* and grows a blank rate at the level ("5% a year after charges (risk 4)"), and the check step lists the level.
- **People**: a client's panel has *Attitude to risk in this case* (1, Very cautious … 7, Very adventurous, or Not recorded), saved for the case; the card's tag reads "Attitude to risk 4, Balanced". No board shows this field (agreed with the adviser on 14 December 2026).
- **Assets**: an investment's line starts "Risk N" (e.g. "Risk 5 · Stocks and shares ISA · income reinvested"; the board drops the account type, kept here because a holding's name may not say it). A plan above its owner's attitude has the tag "Above Ann’s attitude to risk (4, Balanced)". The Table has a *Risk level* column: "Risk N" for investments, "Risk 1" for cash, "Property growth" or the property's rate, "Investment bond return" or the bond's rate, "Not projected", "Business growth" or the asset's rate. The Visual adds *Investments and pensions by risk level* beside *Who owns what*: today's value at each level, cash at 1, DC pensions included, then each client's attitude ("Ann’s attitude to risk: 4, Balanced. Bob’s: 6, Adventurous. Plans above it are flagged.").
- **Year drill-down › Assets & liabilities**: a *Risk* column in the Table and a *Risk* row on each card in Cards (the level; 1 for cash; "Property"; "–" for bonds, other assets and debts). The investment and pension cards' growth note names the level: "5% (risk 4 setting)".

## Year drill-down: Assets & liabilities Visual (FAT-110)

The Visual view follows the DrillAssets board section by section. The pensions panel always shows; every other section shows only when the household has something in it. There are no example panels: the adviser saw the board's dashed examples during review (14 December 2026) and asked for them to go.

- **Pensions and allowances**: one group per living client, "{Name}’s pensions", aged N.
  - **Totals**: three tiles. Below them is the *Lump sum allowance used* bar ("£X of £268,275 · N%"), then:
    - *Tax-free cash still to come from this pot*: 25%, or the pot's protected share, of what is uncrystallised, capped at the allowance left;
    - *Lump sum allowance left*: "The cap across all their pensions";
    - the lump sum and death benefit allowance line and bar.
  - **Each DC pot** gets a card:
    - **Header**: the plan type and provider ("Personal pension", "Acme SIPP · flexible drawdown"), with the *DC* badge and one of *Partly crystallised*, *Fully crystallised*, *Uncrystallised* or *Empty*.
    - **Split bar and figures**: an uncrystallised/drawdown bar, with *Uncrystallised*, *In drawdown* and *Tax-free cash taken* (e.g. "£50,000 in 2026/27", or a span of years, or "None").
    - **Rows**:
      - *Income drawn this year*, split by kind when it has more than one: drawdown, UFPLS or small pot lump sum;
      - *Tax-free cash this year*;
      - transfers, with their costs and months out of the market;
      - *Paid in this year*;
      - *Growth this year*: after charges, signed;
      - *Minimum pension age*: "57, reaches it in 2032", "55, reached in 2021", marked "(protected)" for a protected age;
      - *If {name} died this year*: under the death-benefit age, it passes tax-free to whoever inherits; at that age or over, it is taxed as the income of whoever inherits.
  - **State Pension box**: the qualifying years bar (x of 35), or "From the forecast entered"; the rate in today's money; and when it starts or started.
  - **Annual allowance box**: MPAA used of the limit, and since when (the trigger and its tax year). Without the MPAA, the box shows the allowance used with taper, carry forward and any excess.
  - **Below the boxes**: the client's DB schemes, annuities and pots with protected tax-free cash, each as a panel when they have one. The section ends with the board's closing note, which takes both allowances from settings and adds who is under or over the death-benefit age.
- **Investment bonds and the 5% allowance**: a panel per bond.
  - **Header**: the owners' avatar ("A+B" when joint), the name, "Joint, half each · taken out July 2020 · 20 segments", a badge for onshore or offshore, and *Top-slicing relief applies*. A badge shows when it was surrendered or paid out on death.
  - **Figures**: the value and the change on the year, then *Premiums paid*, *Segments left*, *Value of a segment* and *Gain per segment if cashed in* (from the FAT-96 working).
  - **Withdrawals box**: the 5% tax-deferred withdrawals box: used of built up, *Used* (the tax years withdrawals were taken in the projection), *Can take now, no tax yet*, *Added each policy year*; when the allowance started, the policy years done, when the next 5% is added, and "That’s the last" at the 20-year limit.
  - **Note**: the year's withdrawals and chargeable events in words.
  - **Segments**: a dot per segment, purple once cashed in (with the tax year, from the other projected years), blue-ringed when a later year plans to cash it in, green while invested; hover for its value and history.
- **ISAs and Lifetime ISAs**: a panel per stocks and shares ISA (risk level, "Emptied this year" or "New this year", start, growth, paid in and taken out bar, *Growth*, *Taken out, tax-free*); *ISA allowance this year* per client; a Lifetime ISA's *Paid in this year* of the limit, *Government bonus*, *Payments allowed until* (age and year) and *Free to take from* (with the charge before), all from settings.
- **General accounts and tax-advantaged shares**: a general account sold this year shows "Sold this year" (or "Part sold this year"), what it sold for and what the sale was made of (base cost, the gain within the exempt amount, any gain set against losses, the taxed gain), *Capital gains tax* with its rate, and *Dividends before the sale*, all from the owners' capital gains tax working. Otherwise it shows the year's growth, dividends and base cost. VCT, EIS and SEIS holdings share one panel: each lot still held (from the subscriptions entered and those in the projection, the oldest taken first by sales) with its holding period bar, then each holding's value.
- **Cash and savings**: each client's cash reserve (saved or used this year against the start, the interest, their personal savings allowance used); current, easy access and notice accounts (owners and access, interest and each owner's share, personal savings allowance); Premium Bonds ("Not valued" until they have a value); cash ISAs and fixed-term deposits together, a row each, and whether they're drawn in a shortfall.
- **Property**: a home shows its value, equity bar ("Equity 82%", the mortgage or "No mortgage"), growth and whether it's the main residence. A let property shows "{name} · £value" and its equity, the rent this year and its yield, the mortgage interest and its Section 24 credit, growth, and the gain if sold now with CGT at the higher rate ("about"), from the purchase price, costs and improvements entered. A property sold this year shows the sale, the relief and the tax.
- **Other assets**: a business (value, growth, business relief "100% to £X, then 50%" from the inheritance tax settings, not drawn in a shortfall); a car ("Bob’s. Held at £18,000; no CGT on a car."); art and other assets (value, held or growing, the CGT rule on a sale); "Sold 2038/39" when sold.
- **Liabilities**: "£X owed" in the header (green at £0).
  - **Repayment mortgage**: "fix ends 2028" or "Cleared 2035/36", owed, the share repaid of the balance when the projection starts and when it ends, interest and capital repaid this year.
  - **Interest-only mortgage**: the interest at its rate and when it's repaid.
  - **Credit card cleared monthly**: "Not projected as a debt: spending covers it."
  - **Loan**: the share repaid, the monthly payment and when it ends.
  - **Student loan**: the plan, owed, its share of the original, when it's written off, the interest, what's repaid, and the threshold and rate from settings.
- **Show the working**: every panel has a folded *Show the working* link under it, which opens the earlier tickets' full card for the asset (FAT-73 to FAT-107): a bond's chargeable event working and gain if cashed in, a sale's base cost and relief, a student loan's interest rate tooltip and so on. It isn't on the board. It was kept so that nothing the adviser signed off before is lost.
- **Not shown yet**: the board's *Draw order* row on an ISA and the reserve floor on the cash panel ("At the reserve", "Reserve: keep £20,000") need the draw order (Phase 6). The *Residence nil-rate band* row on the home needs the estate (Phase 8). The equity release "From the estate on the second death" needs equity release, which isn't modelled.
- **New setting**: `pensions.deathBenefitTaxFreeAge` (75, HMRC PTM073000). It drives the death row and the closing note now; the tax on inherited pensions comes in Phase 8.
- **Income drawn**: the board splits income into "regular" and "extra". The engine has no such split, so the card splits by kind of withdrawal instead.

## Net assets chart (FAT-111)

- **The switch**: the scenario page's header has *Chart: Cash flow | Net assets* beside the money switch, as on the CashFlow board. The choice is kept in the address (`?chart=assets`) and on links to a year's drill-down and back.
- **The chart**: one bar per year.
  - **Above £0**: what they own at the end of the year, stacked by type in the board's colours. The types are *Property*, *Pensions* (DC pots), *Investments* (ISAs, general accounts, VCT/EIS/SEIS and bonds), *Cash* (cash reserves, accounts and cash ISAs), and *Other assets* (business, car, art; only when there are any).
  - **Below £0**: what they owe, hatched red, as on the Assets board: mortgages, loans and student loans.
  - **The line**: net assets, in ink.
  - **The axis**: runs below £0 only as far as one round figure past the most owed.
  - **Nominal or today's money**: as the cash flow chart, each year divided by its CPI index.
  - **Figures**: every figure is the year's balance sheet (`balanceSheet`), the drill-down's Assets & liabilities tiles: assets, owed and net worth at the end of the year.
- **Gifts, inheritances and payouts** (FAT-99's note): a diamond on top of the bar marks the year one arrives. The hover card says "Includes £X of gifts, inheritances and payouts received this year, paid into the cash reserve: not growth".
- **Hover card**: each type, *Assets*, *Owed*, *Net assets*. Click a year to show it below, as on the cash flow chart.
- **Figures as a table**: each type, then Assets, Owed, Net assets, and the gifts and inheritances column when there are any.
- **Not yet**: the board's *Show IHT estimate* checkbox and the estate-after-IHT line come in Phase 8. *Run Monte Carlo* and its fan come with FAT-181. The stress test chips come in Phase 8c.

## Assets page Visual: owned against owed (FAT-111)

- **The header**: the Assets board's line, "Net worth £X · assets £Y · owed £Z", at today's values. Pensions are the DC pots' fund values. Owed is every mortgage, loan and credit card as entered, plus the student loans.
- **What they own, and what they owe**: the blocks are in the board's order: property, pensions (orange, the Pensions page's), investments and bonds, cash, other. Under them, a hatched red bar of what's owed, drawn to the same scale (its width is owed ÷ owned), and a red line naming each debt: "Mortgage £140,000 and Bob’s student loan £10,000, drawn to the same scale".

## Numbers

`src/app/format.ts` is the one place that turns numbers, money and dates into
text. It rounds for display only; calculations never round.

## Seeing it

`pnpm preview:cashflow` serves the signed-in screens on a sample household
(the tests' in-memory repository and a fake sign-in, so no Supabase) at
http://localhost:5010/cash-flow. http://localhost:5010/kit shows every
component. It is never built or deployed.

## Spending (FAT-100)

Boards Spending, FactSpending and AddSpending. **Spending** (Facts) has Cards, Table and Visual views (view key
`facts.spending`) and three tiles, in today's money for the open scenario: *Spending now*, *Essential* with its share,
and *In retirement, from {year}* (when both clients have retired). "A year" is a typical year: monthly × 12, a
repeating purchase spread over its years, a yearly gift; one-offs are left out of the totals. Cards are grouped
Essential then Discretionary. The Visual draws every year's spending (one-offs included) and *By category, this year*.
A record opens in the panel: *What*, *When*, *Changes over time*, *Inflation and deaths* and, for a gift, *Who gets it
and inheritance tax*; under it *Different in a scenario*, with a pill per scenario.

**Add spending** (`…/spending/new`): *What it is* (16 quick starts in four groups, and links to Liabilities and
stress tests), *Details* (what and when), *Over time and scenarios* (steps, inflation and deaths, and differences held
until the save), *Check and save*. The preview shows the item's years in today's money, the household's spending in
the first year with it, the total over the plan and where it will show.

Left out, with reasons: the board's *How it's entered: Itemised / One total* switch (one total is an item), *Archive*
(delete only, as the other facts), and the Visual's debt and premium categories (with mortgages, loans and
protection). Import is greyed out (Phase 12). Added beyond the board: *Whose age* for a joint item.
