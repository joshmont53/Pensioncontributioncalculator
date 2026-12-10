# VCT, EIS and SEIS (FAT-98): design

Status: approved 10 December 2026 (option A, with clawback). Ticket FAT-98, under FAT-30 (Phase 3j).

## Why

Advisers need to record the VCT, EIS and SEIS holdings a client already has, including when each subscription was made, and to model new subscriptions. That way they can show the income tax saved, the tax-free VCT dividends, and what an early sale costs. Relief depends on how long each subscription has been held, so the dates matter as much as the amounts.

## Goals

- **Holdings:** a holding is an investment account with the account type VCT, EIS or SEIS. Advisers set it up one per product, as they think of it: a particular VCT, or an EIS fund or portfolio service. It has one owner, a value, growth, a yield and charges, as a GIA does.
- **Existing subscriptions** are recorded as lots on the holding: date, amount, relief rate and amount actually given, and the tax year it was claimed in. Each lot has its own holding clock.
- **New subscriptions** are a scenario choice on a holding, like a sale. They are made once or every year, and can be carried back for EIS and SEIS. They go into an existing holding as a top-up, or into a new one added at £0.
- **Income tax relief:** the relief rate times the subscription, within each scheme's yearly limit. It is a tax reduction that never takes income tax below nil, and any relief the tax can't absorb is lost. Carry-back for EIS and SEIS reduces the previous year's tax.
- **VCT dividends** are tax-free. EIS and SEIS dividends are taxed as a GIA's.
- **Sales** use the existing sale choice, matched against the oldest lots first.
  - **Clawback:** relief on a lot still inside its holding period is withdrawn. The amount is the relief rate times what that lot's sale raised, never more than the lot's relief.
  - **VCT gains** are never chargeable and their losses aren't allowable.
  - **EIS and SEIS gains:** exempt on a lot held for its whole holding period with relief kept. Otherwise the gain is chargeable through the existing CGT computation (FAT-91). A loss is allowable on a cost reduced by the relief kept.
- **Holding periods** are settings: VCT 5 years, EIS 3 and SEIS 3. The lot dates are kept for later work.

## Non-goals

- EIS loss relief against income, CGT deferral relief (EIS) and SEIS reinvestment relief: ticket **FAT-170**, which also holds the knowledge-intensive limit and the other withdrawal causes below. Business property relief for inheritance tax: noted on **FAT-125** (Phase 8). The lot dates and relief given are stored so these can be added later.
- The knowledge-intensive EIS limit (£2m). The £1m limit applies; anything over it isn't relieved and gives a warning. The setting stays planned.
- Checking that a company qualifies, or the 30%-connected and other conditions. The adviser is trusted.
- Joint holdings: relief belongs to the person who subscribed.
- Withdrawal of relief for reasons other than a sale, such as receiving value or the company ceasing to qualify.

## Approaches considered

- **A. One holding per product, subscriptions as lots, new subscriptions as scenario choices (chosen).** Top-ups go into the same holding as new lots, each with its own clock. A scenario can be compared with and without the new subscriptions.
- **B. Every subscription is its own holding.** Rejected: many rows for a client who tops up every year, and a sale would have to pick which holding to sell from.
- **C. Future subscriptions as future-dated lots on the holding.** Rejected: they would be case facts, not choices, so you couldn't compare.

## Design

### Data

- **Holdings:**
  - New `asset_types` rows `vct`, `eis` and `seis`, with growth key `economic.investmentReturn`.
  - The wrapper check on `investment_details` becomes `('gia','isa','lisa','vct','eis','seis')`. The wrapper must match the type, as for ISAs.
  - One owner (`isOneOwnerWrapper`).
  - No base cost is asked for; it is saved as 0, and the engine uses the lots' costs.
- **New table `subscription_lots`:**

  | Column | Type | Notes |
  |---|---|---|
  | id | uuid pk | |
  | asset_id | uuid | references `assets`, on delete cascade |
  | subscription_date | date | starts this lot's holding clock |
  | amount | numeric(14,2) > 0 | what was subscribed (the lot's cost) |
  | relief_rate | numeric(5,4), null | null when no relief, e.g. shares bought second-hand |
  | relief_amount | numeric(14,2), null | relief actually given; defaults to rate × amount and may be less, where the tax was too small |
  | claim_tax_year | smallint, null | the tax year it was claimed in; needed when there's a rate |
  | created_at | timestamptz | |

  - The case and owner come from the asset. RLS follows the asset's case, as `bond_premiums` does.
  - `clone_case` copies the lots.
  - A `check_asset_rules` rule allows lots only on a VCT, EIS or SEIS holding.
  - The plan's `lot_type` is dropped, because the holding gives the type. The plan's `carry_back` is dropped, because `claim_tax_year` records it.
- **New scenario event `investment_subscription`** (`scenario_events`, investment_id = the holding, trigger = tax year):
  - params `{ amount, endTaxYear (null = once), increase ('none'|'cpi'|'rate'), increaseRate, carryBack (boolean, EIS and SEIS only) }`, in the shape of `InvestmentSaleParams`;
  - with a check constraint like the sale one.

### Settings (Tax tables, overridable by year)

- **Already there, to be used:** `ventureCapital.vctRate` (20%), `vctLimit` (£200,000), `eisRate` (30%), `eisLimit` (£1,000,000), `seisRate` (50%) and `seisLimit` (£200,000).
- **New:** `ventureCapital.vctHoldingYears` 5, `ventureCapital.eisHoldingYears` 3 and `ventureCapital.seisHoldingYears` 3 (unit years).
- **Stays planned:** `eisLimitKnowledgeIntensive`.

### Engine, each year

1. **New subscriptions:**
   - A subscription choice becomes one lot per year from its tax year to its end year, uprated like a sale's amount.
   - Each lot is dated 6 April of that year, so it's in the account all year.
   - The money comes from the owner's cash reserve, as other outflows do.
   - Its rate is the setting for the subscription year.
   - It's claimed in the same year, or in the year before when `carryBack` is set on an EIS or SEIS lot and the year before is projected. When it isn't projected, the relief is claimed in the subscription year, with a warning.
2. **Relief:**
   - For each person and year, the lots claimed in that year are grouped by scheme. That covers new lots, and existing lots whose `claim_tax_year` is a projected year, which use their own rate and amount.
   - The relief due is the rate × amount, on no more than the scheme's yearly limit, taking lots in date order. A new lot over the limit gets relief only on the part within it, with a warning.
   - It is a Step 6 tax reduction (ITA 2007 s26). It comes after Section 24 and the bond top-slicing and deficiency reliefs, and before the onshore bond's tax treated as paid, never below nil.
   - Where the tax is too small, VCT relief is given first, then EIS, then SEIS. Each lot records the relief it actually got, which is what can be clawed back.
   - The tax with and without the relief shows in the drill-down, like the pension relief figures.
3. **Holdings:** growth, charges and yield work as for a GIA.
   - **VCT yield:** tax-free investment income, kept with the ISA income kind.
   - **EIS and SEIS yield:** dividends, as for a GIA.
4. **Sales** (existing `investment_sale` choices, at the start of the year):
   - The holding's value is spread over the lots in proportion to their cost still held.
   - A sale takes the oldest lots first.
   - For each lot sold from:
     - **Clawback:** where the sale date (6 April) is before the lot date plus the holding years, relief withdrawn = min(lot's relief remaining × share of the lot sold, relief rate × what that part raised).
     - **Gain:** proceeds less the lot's cost (the share sold). It is not chargeable for a VCT. For EIS and SEIS it is exempt when the lot was held the full period with relief kept; otherwise it is chargeable. A loss is allowable on cost less the relief kept.
   - The relief withdrawn is income tax for the sale year: its own figure, in total tax and in the person's income tax, with its own audit line.
5. **Death:**
   - The holding passes on as a GIA does, in the year of death.
   - No relief is withdrawn, because passing on at death isn't a disposal.
   - For the person who inherits it:
     - VCT dividends and gains stay tax-free (a simplification);
     - EIS and SEIS lots are rebased to their value at death, as a GIA is, with no clawback.
6. **Holdings without lots:**
   - The holding has no relief and no clock.
   - VCT sales are exempt.
   - An EIS or SEIS sale has an unknown cost (as a GIA with no base cost), with a warning.

### Screens

- **Assets → Investments:**
  - *Account type* adds VCT, EIS and SEIS. There is no base cost, and *Joint* isn't offered.
  - The row has a *VCT*, *EIS* or *SEIS* badge and a summary, e.g. "3 subscriptions, £45,000 · tax-free dividends".
- **Subscriptions group under the holding** (like *Sales*):
  - Each lot shows its date, amount, relief and claim year, and "clock ends {date}".
  - *Add subscription* opens a form: date, amount, relief rate (blank = none), relief given (defaults to rate × amount) and tax year claimed.
- **New subscriptions in {scenario} group:**
  - Lines like "Subscribe £20,000 a year, 2026/27 to 2030/31".
  - The form asks for the amount, tax year, until, increase, and *Carry back to the previous year* (EIS and SEIS only).
  - A note on the form gives the relief rate and limit from settings.
- **Year drill-down:**
  - **Holding card:** *Subscribed* row; a sale noted with any relief withdrawn and whether the gain is exempt.
  - **Tax card:** a *Venture capital relief* section: each scheme's relief, "capped at the £x of tax due" where it is, and any carry-back. *Relief withdrawn* appears in a sale year.
  - **Capital rows:** a *VCT sale* / *EIS sale* / *SEIS sale* row with an *Exempt* or *Chargeable* pill.
- **Chart and overview:** relief lowers tax and relief withdrawn raises it. No new series.

### Tests

- **SQL:** wrapper and type rules, one owner, lots only on these holdings, lot checks, the subscription event check, and `clone_case` copying the lots.
- **Engine (unit):**
  - relief at each rate;
  - capped at the tax due;
  - the yearly limit, across holdings;
  - carry-back into a projected year, and into the year before the projection (claimed in the subscription year, with a warning);
  - VCT dividends tax-free;
  - clawback inside the period and none after it;
  - clawback capped at the lot's relief;
  - oldest lot first;
  - EIS gain exempt after 3 years and chargeable before;
  - allowable loss on reduced cost;
  - VCT gain and loss ignored;
  - no clawback on death;
  - a holding with no lots.
- **Projection:**
  - invariants on each scenario;
  - two golden cases (awaiting sign-off with FAT-99): new VCT subscriptions with relief capped in one year, and an EIS subscription carried back then sold early with clawback and a chargeable gain.
- **Screens:** UI tests for adding a holding, a lot and a new subscription, and the drill-down rows.
- **Live tests** against dev.

## Calls I made (check these)

1. Each lot's relief amount is recorded, not just the rate, because clawback is limited to the relief actually given.
2. `claim_tax_year` stands in for the planned `carry_back` flag, and `lot_type` is dropped.
3. New subscriptions are dated 6 April, at the start of the year, so a subscription in year Y can be sold without clawback from year Y + 5 (VCT) or Y + 3 (EIS and SEIS).
4. When the tax is too small, VCT relief is used first, then EIS, then SEIS. Venture capital relief comes after Section 24.
5. Relief withdrawn counts as income tax in the sale year.
6. The knowledge-intensive EIS limit is left out (£1m applies).
7. On death: no clawback; an inherited VCT stays tax-free; EIS and SEIS lots are rebased.
8. A carry-back into a year before the projection is claimed in the subscription year instead, with a warning.

## Left to the builder

- Where the lot matching and clawback functions live: a new `investments/ventureCapital.ts`, beside `gia.ts`.
- How `bondGainsTax` takes the venture capital reduction before the tax treated as paid: an extra reduction input.
- The exact wording of notes and warnings, in the style of the LISA ones, with every figure from settings.
