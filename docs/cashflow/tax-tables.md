# Cash flow modeller: UK tax tables (rUK)

<!-- Generated from packages/core/src/cashflow/taxTables/data.ts. Do not edit by hand:
     run `pnpm docs:tax-tables` after changing the data. -->

Values by tax year. **Bold** = legislated; *italic †* = announced (policy published, not yet in law,
or a proposed rate); plain ‡ = projected by the rule shown. Rates as percentages; money in £ a year unless marked /wk.

Projected years use the default economic assumptions (docs/cashflow/config-keys.md; overridable from Phase 1b): CPI 2%,
RPI 3% from 2026/27; same as CPI inflation from 2030/31, earnings 3.5%; triple lock = highest of CPI, earnings and the triple lock minimum (2.5%).

## Income tax

| Item | 2026/27 | 2027/28 | 2028/29 | 2029/30 | 2030/31 | 2031/32 | Source / rule | Notes |
|---|--:|--:|--:|--:|--:|--:|---|---|
| Personal allowance | **£12,570** | **£12,570** | **£12,570** | **£12,570** | **£12,570** | £12,830 ‡ | [1]; after 2030/31: CPI | Frozen until 5 April 2031; CPI-indexed by default afterwards |
| Basic rate band (above the personal allowance) | **£37,700** | **£37,700** | **£37,700** | **£37,700** | **£37,700** | £38,500 ‡ | [1]; after 2030/31: CPI | Frozen until 5 April 2031; higher rate starts at PA + this = £50,270 |
| Additional rate threshold (taxable income) | **£125,140** | **£125,140** | £125,140 ‡ | £125,140 ‡ | £125,140 ‡ | £125,140 ‡ | [2]; after 2027/28: unchanged |  |
| Personal allowance taper starts (adjusted net income) | **£100,000** | **£100,000** | £100,000 ‡ | £100,000 ‡ | £100,000 ‡ | £100,000 ‡ | [2]; after 2027/28: unchanged | £1 of allowance lost per £2 above this |
| Basic rate | **20%** | **20%** | 20% ‡ | 20% ‡ | 20% ‡ | 20% ‡ | [2]; after 2027/28: unchanged |  |
| Higher rate | **40%** | **40%** | 40% ‡ | 40% ‡ | 40% ‡ | 40% ‡ | [2]; after 2027/28: unchanged |  |
| Additional rate | **45%** | **45%** | 45% ‡ | 45% ‡ | 45% ‡ | 45% ‡ | [2]; after 2027/28: unchanged |  |
| Allowances set against other income before savings and dividends | **No** | **Yes** | Yes ‡ | Yes ‡ | Yes ‡ | Yes ‡ | [3]; after 2027/28: unchanged | In whatever order gives the least tax (s25(2)). Against other income first, then savings and dividends in whatever order gives the least tax (s25(3A)) |
| Marriage allowance (transferable) | **£1,260** | **£1,260** | **£1,260** | **£1,260** | **£1,260** | £1,290 ‡ | [2]; after 2030/31: CPI | 10% of the personal allowance rounded up to £10, so frozen with it to 2030-31 |
| Blind person's allowance | **£3,250** | *£3,370 †* | £3,440 ‡ | £3,510 ‡ | £3,590 ‡ | £3,670 ‡ | [2]; after 2027/28: CPI |  |

## Savings income

| Item | 2026/27 | 2027/28 | 2028/29 | 2029/30 | 2030/31 | 2031/32 | Source / rule | Notes |
|---|--:|--:|--:|--:|--:|--:|---|---|
| Starting rate for savings band | **£5,000** | **£5,000** | **£5,000** | **£5,000** | **£5,000** | £5,000 ‡ | [4]; after 2030/31: unchanged | Kept at £5,000 to 2030-31; reduced £1 for £1 by non-savings income above the PA |
| Starting rate for savings | **0%** | **0%** | 0% ‡ | 0% ‡ | 0% ‡ | 0% ‡ | [2]; after 2027/28: unchanged |  |
| Savings basic rate | **20%** | *24% †* | 24% ‡ | 24% ‡ | 24% ‡ | 24% ‡ | [2]; after 2027/28: unchanged | Budget 2025 +2pp and Budget 2026 +2pp from 2027-28 |
| Savings higher rate | **40%** | *44% †* | 44% ‡ | 44% ‡ | 44% ‡ | 44% ‡ | [2]; after 2027/28: unchanged |  |
| Savings additional rate | **45%** | *49% †* | 49% ‡ | 49% ‡ | 49% ‡ | 49% ‡ | [2]; after 2027/28: unchanged |  |
| Personal savings allowance: basic rate taxpayer | **£1,000** | **£1,000** | £1,000 ‡ | £1,000 ‡ | £1,000 ‡ | £1,000 ‡ | [2]; after 2027/28: unchanged |  |
| Personal savings allowance: higher rate taxpayer | **£500** | **£500** | £500 ‡ | £500 ‡ | £500 ‡ | £500 ‡ | [2]; after 2027/28: unchanged |  |
| Personal savings allowance: additional rate taxpayer | **£0** | **£0** | £0 ‡ | £0 ‡ | £0 ‡ | £0 ‡ | [2]; after 2027/28: unchanged | No allowance for additional rate taxpayers |

## Dividends

| Item | 2026/27 | 2027/28 | 2028/29 | 2029/30 | 2030/31 | 2031/32 | Source / rule | Notes |
|---|--:|--:|--:|--:|--:|--:|---|---|
| Dividend allowance | **£500** | **£500** | £500 ‡ | £500 ‡ | £500 ‡ | £500 ‡ | [2]; after 2027/28: unchanged |  |
| Dividend ordinary rate | **10.75%** | **10.75%** | 10.75% ‡ | 10.75% ‡ | 10.75% ‡ | 10.75% ‡ | [2]; after 2027/28: unchanged |  |
| Dividend upper rate | **35.75%** | **35.75%** | 35.75% ‡ | 35.75% ‡ | 35.75% ‡ | 35.75% ‡ | [2]; after 2027/28: unchanged |  |
| Dividend additional rate | **39.35%** | **39.35%** | 39.35% ‡ | 39.35% ‡ | 39.35% ‡ | 39.35% ‡ | [2]; after 2027/28: unchanged |  |

## Property income

| Item | 2026/27 | 2027/28 | 2028/29 | 2029/30 | 2030/31 | 2031/32 | Source / rule | Notes |
|---|--:|--:|--:|--:|--:|--:|---|---|
| Property basic rate | **20%** | *24% †* | 24% ‡ | 24% ‡ | 24% ‡ | 24% ‡ | [2]; after 2027/28: unchanged | Main rates apply in 2026-27. Separate property rates from 2027-28 (England, Wales, NI) |
| Property higher rate | **40%** | *44% †* | 44% ‡ | 44% ‡ | 44% ‡ | 44% ‡ | [2]; after 2027/28: unchanged |  |
| Property additional rate | **45%** | *49% †* | 49% ‡ | 49% ‡ | 49% ‡ | 49% ‡ | [2]; after 2027/28: unchanged |  |
| Property allowance | **£1,000** | £1,000 ‡ | £1,000 ‡ | £1,000 ‡ | £1,000 ‡ | £1,000 ‡ | [5]; after 2026/27: unchanged |  |
| Rent a Room limit | **£7,500** | £7,500 ‡ | £7,500 ‡ | £7,500 ‡ | £7,500 ‡ | £7,500 ‡ | [6]; after 2026/27: unchanged | Halved to £3,750 if shared with someone else |

## Trading income

| Item | 2026/27 | 2027/28 | 2028/29 | 2029/30 | 2030/31 | 2031/32 | Source / rule | Notes |
|---|--:|--:|--:|--:|--:|--:|---|---|
| Trading allowance | **£1,000** | *£3,000 †* | £3,000 ‡ | £3,000 ‡ | £3,000 ‡ | £3,000 ‡ | [5] [7]; after 2027/28: unchanged | To be uprated with the full new State Pension to 2029-30; later figures not yet published |

## National Insurance

| Item | 2026/27 | 2027/28 | 2028/29 | 2029/30 | 2030/31 | 2031/32 | Source / rule | Notes |
|---|--:|--:|--:|--:|--:|--:|---|---|
| Class 1 primary threshold (employee) | **£12,570** | **£12,570** | **£12,570** | **£12,570** | **£12,570** | £12,830 ‡ | [1]; after 2030/31: = incomeTax.personalAllowance | Aligned with the personal allowance |
| Class 1 upper earnings limit | **£50,270** | **£50,270** | **£50,270** | **£50,270** | **£50,270** | £51,330 ‡ | [1]; after 2030/31: = incomeTax.personalAllowance + incomeTax.basicRateLimit | Aligned with the higher rate threshold |
| Lower earnings limit (State Pension qualifying year) | **£129.00/wk** | *£133.00/wk †* | £136.00/wk ‡ | £139.00/wk ‡ | £142.00/wk ‡ | £145.00/wk ‡ | [2]; after 2027/28: CPI |  |
| Employee rate (PT to UEL) | **8%** | **8%** | 8% ‡ | 8% ‡ | 8% ‡ | 8% ‡ | [2]; after 2027/28: unchanged |  |
| Employee rate (above UEL) | **2%** | **2%** | 2% ‡ | 2% ‡ | 2% ‡ | 2% ‡ | [2]; after 2027/28: unchanged |  |
| Employer secondary threshold | **£5,000** | **£5,000** | £5,100 ‡ | £5,202 ‡ | £5,307 ‡ | £5,414 ‡ | [8]; after 2027/28: CPI |  |
| Employer rate | **15%** | **15%** | 15% ‡ | 15% ‡ | 15% ‡ | 15% ‡ | [2]; after 2027/28: unchanged |  |
| Class 4 lower profits limit | **£12,570** | **£12,570** | **£12,570** | **£12,570** | **£12,570** | £12,830 ‡ | [1]; after 2030/31: = incomeTax.personalAllowance |  |
| Class 4 upper profits limit | **£50,270** | **£50,270** | **£50,270** | **£50,270** | **£50,270** | £51,330 ‡ | [1]; after 2030/31: = incomeTax.personalAllowance + incomeTax.basicRateLimit |  |
| Class 4 main rate | **6%** | **6%** | 6% ‡ | 6% ‡ | 6% ‡ | 6% ‡ | [2]; after 2027/28: unchanged |  |
| Class 4 rate above upper profits limit | **2%** | **2%** | 2% ‡ | 2% ‡ | 2% ‡ | 2% ‡ | [2]; after 2027/28: unchanged |  |
| Class 2 small profits threshold | **£7,105** | *£7,355 †* | £7,503 ‡ | £7,654 ‡ | £7,808 ‡ | £7,965 ‡ | [2]; after 2027/28: CPI |  |
| Class 2 voluntary rate | **£3.65/wk** | *£3.80/wk †* | £3.90/wk ‡ | £4.00/wk ‡ | £4.10/wk ‡ | £4.20/wk ‡ | [2]; after 2027/28: CPI |  |
| Class 3 voluntary rate | **£18.40/wk** | *£19.05/wk †* | £19.45/wk ‡ | £19.85/wk ‡ | £20.25/wk ‡ | £20.65/wk ‡ | [2]; after 2027/28: CPI |  |
| Salary sacrifice pension contributions free of NI (cap) | **–** | **–** | **–** | *£2,000 †* | £2,000 ‡ | £2,000 ‡ | [9]; after 2029/30: unchanged | No cap before 6 April 2029. Employee and employer NI due above £2,000 a year |

## Capital gains tax

| Item | 2026/27 | 2027/28 | 2028/29 | 2029/30 | 2030/31 | 2031/32 | Source / rule | Notes |
|---|--:|--:|--:|--:|--:|--:|---|---|
| Annual exempt amount | **£3,000** | **£3,000** | £3,000 ‡ | £3,000 ‡ | £3,000 ‡ | £3,000 ‡ | [2]; after 2027/28: unchanged |  |
| Rate within the basic rate band | **18%** | **18%** | 18% ‡ | 18% ‡ | 18% ‡ | 18% ‡ | [2]; after 2027/28: unchanged |  |
| Rate above the basic rate band | **24%** | **24%** | 24% ‡ | 24% ‡ | 24% ‡ | 24% ‡ | [2]; after 2027/28: unchanged |  |
| Business Asset Disposal Relief rate | **18%** | **18%** | 18% ‡ | 18% ‡ | 18% ‡ | 18% ‡ | [2]; after 2027/28: unchanged |  |
| Business Asset Disposal Relief lifetime limit | **£1,000,000** | *£500,000 †* | £500,000 ‡ | £500,000 ‡ | £500,000 ‡ | £500,000 ‡ | [2]; after 2027/28: unchanged | Reduced from 6 April 2027 (Budget 2026) |
| Investors' relief rate | **18%** | **18%** | 18% ‡ | 18% ‡ | 18% ‡ | 18% ‡ | [2]; after 2027/28: unchanged |  |
| Investors' relief lifetime limit | **£1,000,000** | **£1,000,000** | £1,000,000 ‡ | £1,000,000 ‡ | £1,000,000 ‡ | £1,000,000 ‡ | [2]; after 2027/28: unchanged |  |
| Founders' relief rate | **–** | *10% †* | 10% ‡ | 10% ‡ | 10% ‡ | 10% ‡ | [2]; after 2027/28: unchanged | Not available before 6 April 2027 |
| Private residence relief: final period of ownership | **9 months** | **9 months** | 9 months ‡ | 9 months ‡ | 9 months ‡ | 9 months ‡ | [10]; after 2027/28: unchanged | The last 9 months always count as lived in, if the home was ever the main residence (36 months for some disabled people and care home residents, not modelled) |
| Chattels exemption | **£6,000** | **£6,000** | £6,000 ‡ | £6,000 ‡ | £6,000 ‡ | £6,000 ‡ | [11]; after 2027/28: unchanged | A chattel (art and collectables, FAT-107) sold for this or less has no gain; above it the gain is at most 5/3 of the excess (TCGA 1992 s262) |
| Founders' relief lifetime limit | **–** | *£10,000,000 †* | £10,000,000 ‡ | £10,000,000 ‡ | £10,000,000 ‡ | £10,000,000 ‡ | [2]; after 2027/28: unchanged | Reduced by BADR or investors' relief claimed from 6 April 2027 |

## Inheritance tax

| Item | 2026/27 | 2027/28 | 2028/29 | 2029/30 | 2030/31 | 2031/32 | Source / rule | Notes |
|---|--:|--:|--:|--:|--:|--:|---|---|
| Nil rate band | **£325,000** | **£325,000** | **£325,000** | **£325,000** | **£325,000** | £332,000 ‡ | [4]; after 2030/31: CPI | Frozen until 5 April 2031; CPI-indexed by default afterwards |
| Residence nil rate band | **£175,000** | **£175,000** | **£175,000** | **£175,000** | **£175,000** | £179,000 ‡ | [4]; after 2030/31: CPI | Frozen until 5 April 2031 |
| Residence nil rate band taper starts (estate value) | **£2,000,000** | **£2,000,000** | **£2,000,000** | **£2,000,000** | **£2,000,000** | £2,040,000 ‡ | [4]; after 2030/31: CPI | £1 of RNRB lost per £2 above this |
| Death rate | **40%** | **40%** | 40% ‡ | 40% ‡ | 40% ‡ | 40% ‡ | [2]; after 2027/28: unchanged |  |
| Reduced rate (10%+ of net estate to charity) | **36%** | **36%** | 36% ‡ | 36% ‡ | 36% ‡ | 36% ‡ | [2]; after 2027/28: unchanged |  |
| Chargeable lifetime transfers rate | **20%** | **20%** | 20% ‡ | 20% ‡ | 20% ‡ | 20% ‡ | [2]; after 2027/28: unchanged |  |
| 100% agricultural and business property relief allowance | **£2,500,000** | **£2,500,000** | **£2,500,000** | **£2,500,000** | **£2,500,000** | £2,550,000 ‡ | [12]; after 2030/31: CPI | Combined APR/BPR at 100% up to this; unused amount transferable to a spouse. Fixed to 2030-31 (Budget 2025, raised from £1m Dec 2025); CPI after is an assumption |
| APR/BPR relief above the allowance | **50%** | **50%** | 50% ‡ | 50% ‡ | 50% ‡ | 50% ‡ | [12]; after 2027/28: unchanged |  |
| BPR on AIM and other unlisted-market shares | **50%** | **50%** | 50% ‡ | 50% ‡ | 50% ‡ | 50% ‡ | [12]; after 2027/28: unchanged |  |
| Unused pension funds and death benefits in the estate | **No** | **Yes** | Yes ‡ | Yes ‡ | Yes ‡ | Yes ‡ | [13]; after 2027/28: unchanged | Deaths on or after 6 April 2027 (Finance Act 2026); death-in-service benefits excluded |
| Gifts: annual exemption | **£3,000** | £3,000 ‡ | £3,000 ‡ | £3,000 ‡ | £3,000 ‡ | £3,000 ‡ | [14]; after 2026/27: unchanged | Unused amount carries forward one year |
| Gifts: small gifts per person | **£250** | £250 ‡ | £250 ‡ | £250 ‡ | £250 ‡ | £250 ‡ | [14]; after 2026/27: unchanged |  |

## Pensions

| Item | 2026/27 | 2027/28 | 2028/29 | 2029/30 | 2030/31 | 2031/32 | Source / rule | Notes |
|---|--:|--:|--:|--:|--:|--:|---|---|
| Annual allowance | **£60,000** | **£60,000** | £60,000 ‡ | £60,000 ‡ | £60,000 ‡ | £60,000 ‡ | [2]; after 2027/28: unchanged |  |
| Money purchase annual allowance | **£10,000** | **£10,000** | £10,000 ‡ | £10,000 ‡ | £10,000 ‡ | £10,000 ‡ | [2]; after 2027/28: unchanged |  |
| Tapered AA: threshold income | **£200,000** | £200,000 ‡ | £200,000 ‡ | £200,000 ‡ | £200,000 ‡ | £200,000 ‡ | [15]; after 2026/27: unchanged |  |
| Tapered AA: adjusted income | **£260,000** | **£260,000** | £260,000 ‡ | £260,000 ‡ | £260,000 ‡ | £260,000 ‡ | [2]; after 2027/28: unchanged | £1 of AA lost per £2 above this |
| Tapered AA: minimum | **£10,000** | £10,000 ‡ | £10,000 ‡ | £10,000 ‡ | £10,000 ‡ | £10,000 ‡ | [15]; after 2026/27: unchanged |  |
| Lump sum allowance (max tax-free cash) | **£268,275** | **£268,275** | £268,275 ‡ | £268,275 ‡ | £268,275 ‡ | £268,275 ‡ | [2]; after 2027/28: unchanged |  |
| Lump sum and death benefit allowance | **£1,073,100** | **£1,073,100** | £1,073,100 ‡ | £1,073,100 ‡ | £1,073,100 ‡ | £1,073,100 ‡ | [2]; after 2027/28: unchanged |  |
| Small pot lump sum: most a pot can be | **£10,000** | **£10,000** | £10,000 ‡ | £10,000 ‡ | £10,000 ‡ | £10,000 ‡ | [16]; after 2027/28: unchanged | Since 27 March 2014. The whole pot is paid out |
| Gross contributions relievable with no earnings | **£3,600** | £3,600 ‡ | £3,600 ‡ | £3,600 ‡ | £3,600 ‡ | £3,600 ‡ | [17]; after 2026/27: unchanged | Relief-at-source schemes only (£2,880 net). Otherwise relief is capped at 100% of relevant UK earnings |
| Normal minimum pension age | **55** | **55** | **57** | 57 ‡ | 57 ‡ | 57 ‡ | [18]; after 2028/29: unchanged | From 6 April 2028; some members have a protected lower age |
| Age at death before which inherited pensions are paid free of income tax | **75** | **75** | 75 ‡ | 75 ‡ | 75 ‡ | 75 ‡ | [19]; after 2027/28: unchanged | Death before 75: drawdown and lump sums paid to beneficiaries tax-free (within the LSDBA); at 75 or over, taxed as their income |
| Pension Tax Allowance: income up to which the full credit applies | **–** | *£13,037 †* | *£13,037 †* | *£13,037 †* | *– †* | – ‡ | [20]; after 2030/31: unchanged | Not available before 2027-28. Over State Pension age; up to ~£94 credit, withdrawn £1 per £3 above. 2028-29 and 2029-30 to be uprated (not yet published). Ends after 2029-30 |
| Pension Tax Allowance: income at which the credit is fully withdrawn | **–** | *£13,319 †* | *£13,319 †* | *£13,319 †* | *– †* | – ‡ | [20]; after 2030/31: unchanged |  |

## State Pension

| Item | 2026/27 | 2027/28 | 2028/29 | 2029/30 | 2030/31 | 2031/32 | Source / rule | Notes |
|---|--:|--:|--:|--:|--:|--:|---|---|
| New State Pension (full rate) | **£241.30/wk** | *£250.70/wk †* | £259.45/wk ‡ | £268.55/wk ‡ | £277.95/wk ‡ | £287.70/wk ‡ | [21] [22]; after 2027/28: triple lock | Proposed rate (£13,036.40 a year) |
| Basic State Pension (full rate, pre-2016 pensioners) | **£184.90/wk** | £191.35/wk ‡ | £198.05/wk ‡ | £205.00/wk ‡ | £212.20/wk ‡ | £219.65/wk ‡ | [23]; after 2026/27: triple lock |  |
| Deferral increase for every 9 weeks put off (new State Pension) | **1%** | **1%** | 1% ‡ | 1% ‡ | 1% ‡ | 1% ‡ | [24]; after 2027/28: unchanged | About 5.8% for each year deferred; the extra rises with CPI |

## ISAs

| Item | 2026/27 | 2027/28 | 2028/29 | 2029/30 | 2030/31 | 2031/32 | Source / rule | Notes |
|---|--:|--:|--:|--:|--:|--:|---|---|
| ISA subscription limit | **£20,000** | **£20,000** | £20,000 ‡ | £20,000 ‡ | £20,000 ‡ | £20,000 ‡ | [2]; after 2027/28: unchanged |  |
| Cash ISA limit (under 65) | **£20,000** | **£20,000** | £20,000 ‡ | £20,000 ‡ | £20,000 ‡ | £20,000 ‡ | [25]; after 2027/28: unchanged | Planned cut to £12,000 from April 2027 was cancelled at Budget 2026 |
| Junior ISA limit | **£9,000** | **£9,000** | £9,000 ‡ | £9,000 ‡ | £9,000 ‡ | £9,000 ‡ | [2]; after 2027/28: unchanged |  |
| Lifetime ISA limit (part of the ISA limit) | **£4,000** | £4,000 ‡ | £4,000 ‡ | £4,000 ‡ | £4,000 ‡ | £4,000 ‡ | [26]; after 2026/27: unchanged | Can pay in until age 50 |
| Lifetime ISA government bonus | **25%** | 25% ‡ | 25% ‡ | 25% ‡ | 25% ‡ | 25% ‡ | [26]; after 2026/27: unchanged |  |
| Lifetime ISA withdrawal charge (unauthorised) | **25%** | 25% ‡ | 25% ‡ | 25% ‡ | 25% ‡ | 25% ‡ | [26]; after 2026/27: unchanged | No charge from 60, for a first home, terminal illness or on death |
| Lifetime ISA: youngest age to pay in | **18** | 18 ‡ | 18 ‡ | 18 ‡ | 18 ‡ | 18 ‡ | [26]; after 2026/27: unchanged | Age on 6 April in the projection |
| Lifetime ISA: no payments in from age | **50** | 50 ‡ | 50 ‡ | 50 ‡ | 50 ‡ | 50 ‡ | [26]; after 2026/27: unchanged | Age on 6 April in the projection |
| Lifetime ISA: withdrawals free of the charge from age | **60** | 60 ‡ | 60 ‡ | 60 ‡ | 60 ‡ | 60 ‡ | [26]; after 2026/27: unchanged | Age on 6 April in the projection |

## Venture capital schemes

| Item | 2026/27 | 2027/28 | 2028/29 | 2029/30 | 2030/31 | 2031/32 | Source / rule | Notes |
|---|--:|--:|--:|--:|--:|--:|---|---|
| EIS income tax relief | **30%** | 30% ‡ | 30% ‡ | 30% ‡ | 30% ‡ | 30% ‡ | [27]; after 2026/27: unchanged |  |
| EIS annual limit | **£1,000,000** | £1,000,000 ‡ | £1,000,000 ‡ | £1,000,000 ‡ | £1,000,000 ‡ | £1,000,000 ‡ | [27]; after 2026/27: unchanged | £2m if the excess is in knowledge-intensive companies |
| EIS annual limit incl. knowledge-intensive | **£2,000,000** | £2,000,000 ‡ | £2,000,000 ‡ | £2,000,000 ‡ | £2,000,000 ‡ | £2,000,000 ‡ | [27]; after 2026/27: unchanged |  |
| SEIS income tax relief | **50%** | 50% ‡ | 50% ‡ | 50% ‡ | 50% ‡ | 50% ‡ | [27]; after 2026/27: unchanged |  |
| SEIS annual limit | **£200,000** | £200,000 ‡ | £200,000 ‡ | £200,000 ‡ | £200,000 ‡ | £200,000 ‡ | [27]; after 2026/27: unchanged |  |
| VCT income tax relief | **20%** | 20% ‡ | 20% ‡ | 20% ‡ | 20% ‡ | 20% ‡ | [27]; after 2026/27: unchanged | Cut from 30% for shares issued from 6 April 2026 |
| VCT annual limit | **£200,000** | £200,000 ‡ | £200,000 ‡ | £200,000 ‡ | £200,000 ‡ | £200,000 ‡ | [27]; after 2026/27: unchanged |  |
| VCT minimum holding period | **5 years** | 5 years ‡ | 5 years ‡ | 5 years ‡ | 5 years ‡ | 5 years ‡ | [27]; after 2026/27: unchanged | Relief is withdrawn on shares sold sooner |
| EIS minimum holding period | **3 years** | 3 years ‡ | 3 years ‡ | 3 years ‡ | 3 years ‡ | 3 years ‡ | [27]; after 2026/27: unchanged | Relief is withdrawn on shares sold sooner, and the gain is chargeable |
| SEIS minimum holding period | **3 years** | 3 years ‡ | 3 years ‡ | 3 years ‡ | 3 years ‡ | 3 years ‡ | [27]; after 2026/27: unchanged | Relief is withdrawn on shares sold sooner, and the gain is chargeable |

## Investment bonds

| Item | 2026/27 | 2027/28 | 2028/29 | 2029/30 | 2030/31 | 2031/32 | Source / rule | Notes |
|---|--:|--:|--:|--:|--:|--:|---|---|
| Withdrawal allowance a policy year, as a share of each premium | **5%** | 5% ‡ | 5% ‡ | 5% ‡ | 5% ‡ | 5% ‡ | [28]; after 2026/27: unchanged | Built up each insurance year, from the year the premium is paid; unused allowance carries forward |
| Withdrawal allowance runs for | **20 years** | 20 years ‡ | 20 years ‡ | 20 years ‡ | 20 years ‡ | 20 years ‡ | [28]; after 2026/27: unchanged | Insurance years, counted per premium from the year it is paid |

## Student loans

| Item | 2026/27 | 2027/28 | 2028/29 | 2029/30 | 2030/31 | 2031/32 | Source / rule | Notes |
|---|--:|--:|--:|--:|--:|--:|---|---|
| Plan 1 repayment threshold | **£26,900** | *£28,005 †* | £28,845 ‡ | £29,710 ‡ | £30,305 ‡ | £30,910 ‡ | [8] [29]; after 2027/28: RPI |  |
| Plan 2 repayment threshold | **£29,385** | *£29,385 †* | *£29,385 †* | *£29,385 †* | £29,975 ‡ | £30,575 ‡ | [8] [29] [30]; after 2029/30: RPI | Maintained to 2029-30 (Budget 2025); RPI from April 2030 |
| Plan 4 repayment threshold | **£33,795** | £34,810 ‡ | £35,855 ‡ | £36,930 ‡ | £37,670 ‡ | £38,425 ‡ | [8]; after 2026/27: RPI | 2027-28 figure not yet found |
| Plan 5 repayment threshold | **£25,000** | *£26,025 †* | £26,805 ‡ | £27,610 ‡ | £28,160 ‡ | £28,725 ‡ | [8] [29]; after 2027/28: RPI |  |
| Postgraduate loan repayment threshold | **£21,000** | **£21,000** | £21,000 ‡ | £21,000 ‡ | £21,000 ‡ | £21,000 ‡ | [8]; after 2027/28: unchanged |  |
| Repayment rate (plans 1, 2, 4, 5) | **9%** | **9%** | 9% ‡ | 9% ‡ | 9% ‡ | 9% ‡ | [8]; after 2027/28: unchanged |  |
| Postgraduate repayment rate | **6%** | **6%** | 6% ‡ | 6% ‡ | 6% ‡ | 6% ‡ | [8]; after 2027/28: unchanged |  |
| Unearned income ignored unless over | **£2,000** | £2,000 ‡ | £2,000 ‡ | £2,000 ‡ | £2,000 ‡ | £2,000 ‡ | [31]; after 2026/27: unchanged | If over £2,000, ALL unearned income counts, not just the excess (HMRC CSLM16035) |
| Plan 1 interest rate (set each 1 September) | *4.1% †* | 3% ‡ | 3% ‡ | 3% ‡ | 3% ‡ | 2% ‡ | [32] [29]; after 2026/27: RPI (year before) | RPI (4.1%), lower than Bank Rate + 1% (4.75%); after 2026/27 Bank Rate isn’t modelled |
| Plan 2 interest rate: lowest, on income at or below the threshold (set each 1 September) | *4.1% †* | 3% ‡ | 3% ‡ | 3% ‡ | 3% ‡ | 2% ‡ | [33] [29]; after 2026/27: RPI (year before) | RPI |
| Plan 2 interest rate: highest, while studying and on the highest incomes (set each 1 September) | *6% †* | 6% ‡ | 6% ‡ | 6% ‡ | 6% ‡ | 5% ‡ | [33] [29]; after 2026/27: RPI (year before) + 3% | RPI + 3%. RPI + 3% (7.1%), capped at 6% from 1 September 2026 to 31 August 2027 |
| Plan 2 interest: most added to the lowest rate, on a sliding scale by income | *3% †* | 3% ‡ | 3% ‡ | 3% ‡ | 3% ‡ | 3% ‡ | [33]; after 2026/27: unchanged |  |
| Plan 2 interest: income from which the most is added | *£52,885 †* | £54,470 ‡ | £56,105 ‡ | £57,790 ‡ | £58,945 ‡ | £60,125 ‡ | [33]; after 2026/27: RPI | Later years not yet announced; assumed to rise with RPI |
| Plan 4 interest rate (set each 1 September) | *4.1% †* | 3% ‡ | 3% ‡ | 3% ‡ | 3% ‡ | 2% ‡ | [34] [35]; after 2026/27: RPI (year before) | Same rule as Plan 1: RPI or Bank Rate + 1%, whichever is lower |
| Plan 5 interest rate (set each 1 September) | *4.1% †* | 3% ‡ | 3% ‡ | 3% ‡ | 3% ‡ | 2% ‡ | [36] [29]; after 2026/27: RPI (year before) | RPI |
| Postgraduate Loan interest rate (set each 1 September) | *6% †* | 6% ‡ | 6% ‡ | 6% ‡ | 6% ‡ | 5% ‡ | [37] [29]; after 2026/27: RPI (year before) + 3% | RPI + 3%. RPI + 3% (7.1%), capped at 6% from 1 September 2026 to 31 August 2027 |
| Plan 1 written off after (first loan on or after 1 September 2006) | **25 years** | 25 years ‡ | 25 years ‡ | 25 years ‡ | 25 years ‡ | 25 years ‡ | [38]; after 2026/27: unchanged |  |
| Plan 2 written off after | **30 years** | 30 years ‡ | 30 years ‡ | 30 years ‡ | 30 years ‡ | 30 years ‡ | [38]; after 2026/27: unchanged |  |
| Plan 4 written off after | **30 years** | 30 years ‡ | 30 years ‡ | 30 years ‡ | 30 years ‡ | 30 years ‡ | [38]; after 2026/27: unchanged | Also at 65 if the first loan was before 1 August 2007, whichever is sooner |
| Plan 5 written off after | **40 years** | 40 years ‡ | 40 years ‡ | 40 years ‡ | 40 years ‡ | 40 years ‡ | [38]; after 2026/27: unchanged |  |
| Postgraduate Loan written off after | **30 years** | 30 years ‡ | 30 years ‡ | 30 years ‡ | 30 years ‡ | 30 years ‡ | [38]; after 2026/27: unchanged |  |
| Older Plan 1 and Plan 4 loans written off at age | **65** | 65 ‡ | 65 ‡ | 65 ‡ | 65 ‡ | 65 ‡ | [38]; after 2026/27: unchanged | Plan 1 first loan before 1 September 2006; Plan 4 before 1 August 2007 |

## Sources

1. [Maintaining Income Tax and equivalent NICs thresholds until 5 April 2031](https://www.gov.uk/government/publications/maintaining-income-tax-and-equivalent-national-insurance-contributions-thresholds-until-5-april-2031): checked 2026-12-04
2. [Budget 2026 OOTLAR, Annex A: rates and allowances (2026-27 and 2027-28)](https://www.gov.uk/government/publications/budget-2026-overview-of-tax-legislation-and-rates-ootlar/annex-a-rates-and-allowances): checked 2026-12-04
3. [Income Tax Act 2007 s25: the order allowances are deducted in (s25(3A), other income first, from 2027-28: Finance Act 2026 s6)](https://www.legislation.gov.uk/ukpga/2007/3/section/25): checked 2026-12-07
4. [Budget 2025 OOTLAR (threshold freezes to 2030-31, IHT bands, starting rate for savings)](https://www.gov.uk/government/publications/budget-2025-overview-of-tax-legislation-and-rates-ootlar/budget-2025-overview-of-tax-legislation-and-rates-ootlar): checked 2026-12-04
5. [Tax Confident: extra income (property and trading allowances)](https://taxconfident.campaign.gov.uk/working-life/changing-work-income/extra-income/): checked 2026-12-04
6. [HS223 Rent a Room Scheme (2026)](https://www.gov.uk/government/publications/rent-a-room-for-traders-hs223-self-assessment-helpsheet/hs223-rent-a-room-scheme-2026): checked 2026-12-04
7. [Increasing the trading allowance (to £3,000 from 6 April 2027)](https://www.gov.uk/government/publications/income-tax-increasing-the-trading-allowance/increasing-the-trading-allowance): checked 2026-12-04
8. [Rates and thresholds for employers 2026 to 2027](https://www.gov.uk/guidance/rates-and-thresholds-for-employers-2026-to-2027): checked 2026-12-04
9. [Changes to salary sacrifice for pensions from April 2029](https://www.gov.uk/government/publications/changes-to-salary-sacrifice-for-pensions-from-april-2029/changes-to-salary-sacrifice-for-pensions-from-april-2029): checked 2026-12-04
10. [Private residence relief (HS283): final period exemption of 9 months from 6 April 2020 (TCGA 1992 s223)](https://www.gov.uk/government/publications/private-residence-relief-hs283-self-assessment-helpsheet): checked 2026-12-09
11. [Chattels and capital gains tax (HMRC CG76550, TCGA 1992 s262): no gain on a chattel sold for £6,000 or less; above that the gain is at most 5/3 of the excess](https://www.gov.uk/hmrc-internal-manuals/capital-gains-manual/cg76550): checked 2026-12-13
12. [Agricultural property relief and business property relief changes](https://www.gov.uk/government/publications/changes-to-agricultural-property-relief-and-business-property-relief/agricultural-property-relief-and-business-property-relief-changes): checked 2026-12-04
13. [Inheritance Tax: unused pension funds and death benefits (from 6 April 2027)](https://www.gov.uk/government/publications/inheritance-tax-unused-pension-funds-and-death-benefits/inheritance-tax-unused-pension-funds-and-death-benefits): checked 2026-12-04
14. [How Inheritance Tax works: rules on giving gifts](https://www.gov.uk/inheritance-tax/gifts): checked 2026-12-04
15. [Pension schemes rates and allowances](https://www.gov.uk/government/publications/rates-and-allowances-pension-schemes/pension-schemes-rates): checked 2026-12-04
16. [HMRC Pensions Tax Manual PTM063700: small pension payments (regulations 11, 11A and 12, SI 2009/1171)](https://www.gov.uk/hmrc-internal-manuals/pensions-tax-manual/ptm063700): checked 2026-12-04
17. [Tax on your private pension contributions: tax relief (£2,880 net / £3,600 gross with no earnings)](https://www.gov.uk/tax-on-your-private-pension/pension-tax-relief): checked 2026-12-04
18. [Increasing normal minimum pension age (55 to 57 from 6 April 2028, Finance Act 2022)](https://www.gov.uk/government/publications/increasing-normal-minimum-pension-age): checked 2026-12-04
19. [Pension death benefits: tax-free if the member dies before 75, taxed as the beneficiary’s income from 75 (HMRC Pensions Tax Manual PTM073000)](https://www.gov.uk/hmrc-internal-manuals/pensions-tax-manual/ptm073000): checked 2026-12-14
20. [Pension Tax Allowance explainer](https://www.gov.uk/government/publications/pension-tax-allowance-explainer/pension-tax-allowance-explainer): checked 2026-12-04
21. [The new State Pension: what you'll get](https://www.gov.uk/new-state-pension/what-youll-get): checked 2026-12-04
22. [Proposed benefit and pension rates 2027 to 2028](https://www.gov.uk/government/publications/benefit-and-pension-rates-2027-to-2028/proposed-benefit-and-pension-rates-2027-to-2028): checked 2026-12-04
23. [Benefit and pension rates 2026 to 2027](https://www.gov.uk/government/publications/benefit-and-pension-rates-2026-to-2027/proposed-benefit-and-pension-rates-2026-to-2027): checked 2026-12-04
24. [Delay (defer) your State Pension: what you get](https://www.gov.uk/deferring-state-pension/what-you-get): checked 2026-12-06
25. [ISA: changes to reporting (cash ISA limit reduction not implemented, Budget 2026)](https://www.gov.uk/government/publications/changes-to-individual-savings-account-reporting/individual-savings-account-changes-to-reporting): checked 2026-12-04
26. [Lifetime ISA](https://www.gov.uk/lifetime-isa): checked 2026-12-04
27. [Tax relief for investors using venture capital schemes](https://www.gov.uk/guidance/venture-capital-schemes-tax-relief-for-investors): checked 2026-12-04
28. [ITTOIA 2005 s507: periodic calculations for life insurance policies (each premium’s 5% allowable element for each insurance year from the year it was paid, up to 20)](https://www.legislation.gov.uk/ukpga/2005/5/section/507): checked 2026-12-10
29. [Student loans interest rates and repayment threshold announcement (2027 to 2028)](https://www.gov.uk/government/news/student-loans-interest-rates-and-repayment-threshold-announcement--7): checked 2026-12-04
30. [Budget 2025 (Plan 2 student loan threshold maintained 2027-28 to 2029-30)](https://www.gov.uk/government/publications/budget-2025-document/budget-2025-html): checked 2026-12-04
31. [Tell HMRC about a student or postgraduate loan in your tax return (unearned income over £2,000)](https://www.gov.uk/guidance/tell-hmrc-about-a-student-loan-in-your-tax-return): checked 2026-12-04
32. [SLC: How interest is calculated, Plan 1](https://www.gov.uk/guidance/how-interest-is-calculated-plan-1): checked 2026-12-08
33. [SLC: How interest is calculated, Plan 2 (sliding scale, thresholds and cap)](https://www.gov.uk/guidance/how-interest-is-calculated-plan-2): checked 2026-12-08
34. [SLC: How interest is calculated, Plan 4](https://www.gov.uk/guidance/how-interest-is-calculated-plan-4): checked 2026-12-08
35. [Repaying your student loan: how much you repay (current interest rates)](https://www.gov.uk/repaying-your-student-loan/what-you-pay): checked 2026-12-08
36. [SLC: How interest is calculated, Plan 5](https://www.gov.uk/guidance/how-interest-is-calculated-plan-5): checked 2026-12-08
37. [SLC: How interest is calculated, Postgraduate Loan](https://www.gov.uk/guidance/how-interest-is-calculated-postgraduate-loan): checked 2026-12-08
38. [Repaying your student loan: when your student loan gets written off or cancelled](https://www.gov.uk/repaying-your-student-loan/when-your-student-loan-gets-written-off-or-cancelled): checked 2026-12-08
