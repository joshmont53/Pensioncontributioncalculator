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
| `…/scenarios/:id/people`, `…/income` | a fact section on a page of its own ("open in a new tab") |
| `/cash-flow/clients/:id/people` | People, for a client with no case yet |

The left sidebar has the household (its menu edits, archives and restores it),
the case switcher (switch, new, edit, clone, archive, restore), the case's
scenarios (each with a menu: rename, duplicate, make base, archive, restore),
the fact sections and Settings. It collapses; the choice is remembered in the
browser. Below `lg` it sits above the main area.

`?panel=people` (or `income`, …) opens a section in the slide-over, so the
chart stays in view and updates when a change is saved. People and Income
edit in place: a row opens into its form. Sections for later phases open a
placeholder naming the phase (`workspace/sections.ts`).

The engine gets the household exactly as before: people who aren't archived,
clients first. Moving to another client or case keeps the page mounted, so
data loaded for the previous address is never used (`loadKey`).

## Numbers

`src/app/format.ts` is the one place that turns numbers, money and dates into
text. It rounds for display only; calculations never round.

## Seeing it

`pnpm preview:cashflow` serves the signed-in screens on a sample household
(the tests' in-memory repository and a fake sign-in, so no Supabase) at
http://localhost:5010/cash-flow. http://localhost:5010/kit shows every
component. It is never built or deployed.
