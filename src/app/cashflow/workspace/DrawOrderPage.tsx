import { useEffect, useMemo, useState, type DragEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import {
  FUNDING_STRATEGY_LABELS, LIMITS_FOR_KIND, strategyFromSetting, strategySettingValue, taxYearLabel,
  type AssumptionOverride, type Case, type FundingLimit, type FundingStrategy, type OtherAsset, type OverrideLevel, type Person,
  type Projection, type Property, type Scenario, type ScenarioFundingRows, type ScenarioFundingSave,
} from '@calc/core/cashflow';
import { MoneyInput, NativeSelect, Switch } from '../../kit';
import { toRepositoryError } from '../data/errors';
import { useRepository } from '../data/RepositoryProvider';
import {
  drawPlans, heldBackPlans, heldBackText, moveRow, orderLines, orderRows, savedOrder, strategyOutcome,
  type DrawOrderPlans, type DrawPlan, type OrderLine, type OrderRow, type StrategyOutcome,
} from '../drawOrder';
import { formatPounds } from '../../format';
import { STRATEGY_CHOICES, limitLabel } from '../funding';
import { parseMoney } from '../incomes';
import { resolveForLevel } from '../settings';

/** The strategy text under the strategies (the DrawOrder board); the bond allowance from the settings. */
const strategyText = (s: FundingStrategy, bondAllowance: string) => (s === 'tax_efficient'
  ? `The default. Cash above what it keeps, then pension up to each person’s personal allowance left (tax-free), general accounts up to the CGT exempt amount, ISAs, the rest of the general accounts, pension within the basic rate band, bonds up to the ${bondAllowance} allowance, then everything else.`
  : STRATEGY_TEXT[s]);
const STRATEGY_TEXT: Record<Exclude<FundingStrategy, 'tax_efficient'>, string> = {
  isa_first: 'Cash, then ISAs, general accounts, bonds, and pensions last.',
  pension_first: 'Cash, then pensions from minimum pension age, then general accounts, bonds and ISAs.',
  preserve_pension: 'Keeps the pensions as long as possible: cash, general accounts, ISAs and bonds first; pensions only when everything else is used.',
  natural_yield: 'Only the income the plans produce first (this year’s yield from general accounts and ISAs), leaving the capital; then Tax Efficient for the rest.',
  equalised: 'Tax Efficient, but pension draws are shared so the couple’s taxable incomes are as even as possible each year.',
  custom: 'Your own order, plan by plan: move plans up or down, leave them out, and set how much each step draws.',
};

const LEVELS: { id: OverrideLevel; label: string }[] = [
  { id: 'global', label: 'Adviser default' }, { id: 'case', label: 'This case' }, { id: 'scenario', label: 'This scenario' },
];

type Choice = ScenarioFundingSave['plans'] extends (infer T)[] | undefined ? T : never;

interface Props {
  caseRecord: Case;
  scenario: Scenario;
  scenarios: Scenario[];
  /** The household, clients first. */
  people: Person[];
  /** The plans the scenario sees. */
  plans: DrawOrderPlans;
  properties: Property[];
  otherAssets: OtherAsset[];
  funding: ScenarioFundingRows;
  overrides: AssumptionOverride[];
  projection: Projection | null;
  /** The first client's age at the end of the plan (their life expectancy), for "Savings left when Ann is 90". */
  endAge: number | null;
  /** Runs the scenario with other overrides (the strategies compared). */
  projectWith: (overrides: AssumptionOverride[]) => Projection | null;
  chartHref: string;
  pageHref: (scenarioId: string) => string;
  yearHref: (year: number) => string;
  reload: () => void;
}

/** A scenario's Draw order (FAT-113, the DrawOrder board). */
export function DrawOrderPage(props: Props) {
  const { caseRecord: c, scenario, scenarios, people, plans: facts, funding, overrides, projection, reload } = props;
  const repo = useRepository();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState<number | null>(null);

  const ctx = { level: 'scenario' as const, caseId: c.id, scenarioId: scenario.id };
  const resolved = useMemo(() => resolveForLevel(ctx, overrides, c.startTaxYear, 1), [overrides, c.startTaxYear, scenario.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const year = resolved.years[0];
  const strategy = strategyFromSetting(Number(year.values['funding.strategy']));
  const src = year.sources['funding.strategy'];
  const level: OverrideLevel = src.kind === 'override' ? src.level : 'global';

  const plans = useMemo(() => drawPlans(facts, people, scenario.name, year, projection), [facts, people, scenario.name, year, projection]);
  const custom = useMemo(() => savedOrder(funding, scenario.id), [funding, scenario.id]);
  const choices: Choice[] = useMemo(() => funding.plans.filter((p) => p.scenarioId === scenario.id)
    .map((p) => ({ assetId: p.assetId, excluded: p.excluded, putBack: p.putBack, keepAtLeast: p.keepAtLeast })), [funding, scenario.id]);
  const choiceOf = (id: string) => choices.find((x) => x.assetId === id);
  const lines = useMemo(() => orderLines(strategy, plans, people, custom), [strategy, plans, people, custom]);
  const held = useMemo(() => heldBackPlans(projection), [projection]);
  const hidden = (id: string) => !!choiceOf(id)?.excluded || held.some((h) => h.planId === id);
  const allRows = orderRows(lines, plans, strategy);
  const rows = allRows.filter((r) => !r.lines.some((l) => hidden(l.planId)));
  const planOf = (id: string) => plans.find((p) => p.id === id) as DrawPlan;

  async function act(fn: () => Promise<unknown>) {
    setError(null);
    try {
      await fn();
      reload();
    } catch (e) {
      setError(toRepositoryError(e).message);
    }
  }
  const where = (scope: OverrideLevel) => ({ scope, caseId: scope === 'global' ? null : c.id, scenarioId: scope === 'scenario' ? scenario.id : null, key: 'funding.strategy' });
  const setAt = (scope: OverrideLevel, value: number) => repo.overrides.set({ ...where(scope), value, fromTaxYear: null, toTaxYear: null, note: null, uprateBy: null });
  const clearAt = (scope: OverrideLevel) => repo.overrides.clear({ ...where(scope), fromTaxYear: null, toTaxYear: null, rules: false });
  const hasOwn = (scope: OverrideLevel) => overrides.some((o) => o.key === 'funding.strategy' && o.scope === scope && o.caseId === c.id && (scope !== 'scenario' || o.scenarioId === scenario.id));

  /** Set it for: where the strategy is set. */
  const pickLevel = (to: OverrideLevel) => to !== level && act(async () => {
    const v = strategySettingValue(strategy);
    if (to === 'global') {
      if (hasOwn('scenario')) await clearAt('scenario');
      if (hasOwn('case')) await clearAt('case');
    } else if (to === 'case') {
      await setAt('case', v);
      if (hasOwn('scenario')) await clearAt('scenario');
    } else {
      await setAt('scenario', v);
    }
  });
  /** A strategy, set where the strategy is set now (from the adviser default: for this scenario). */
  const saveStrategy = (s: FundingStrategy) => setAt(level === 'global' ? 'scenario' : level, strategySettingValue(s));
  const pickStrategy = (s: FundingStrategy) => s !== strategy && act(async () => {
    // Custom starts from the order shown
    if (s === 'custom' && custom.length === 0) await saveChoices(choices, lines);
    await saveStrategy(s);
  });
  const saveChoices = (next: Choice[], order: OrderLine[]) => repo.scenarioFunding.save(scenario.id, {
    plans: next.filter((p) => p.excluded || p.putBack || p.keepAtLeast != null),
    order: order.map((l) => ({ assetId: l.planId, drawLimit: l.limit })),
  });
  const withChoice = (id: string, change: Partial<Choice>) => {
    const has = choiceOf(id);
    return has ? choices.map((x) => (x.assetId === id ? { ...x, ...change } : x)) : [...choices, { assetId: id, excluded: false, putBack: false, keepAtLeast: null, ...change }];
  };
  /** Moving a plan makes the strategy Custom, from the order shown. */
  const toCustom = (order: OrderLine[], next: Choice[] = choices) => act(async () => {
    await saveChoices(next, order);
    if (strategy !== 'custom') await repo.overrides.set({ ...where('scenario'), value: strategySettingValue('custom'), fromTaxYear: null, toTaxYear: null, note: null, uprateBy: null });
  });
  const move = (from: number, to: number) => toCustom(moveRow(lines, rows, from, to));
  const leaveOut = (r: OrderRow) => {
    let next = choices;
    for (const l of r.lines) next = next.some((x) => x.assetId === l.planId) ? next.map((x) => (x.assetId === l.planId ? { ...x, excluded: true, putBack: false } : x)) : [...next, { assetId: l.planId, excluded: true, putBack: false, keepAtLeast: null }];
    return toCustom(lines, next);
  };
  const setLimit = (line: OrderLine, limit: FundingLimit) => act(() => saveChoices(choices, lines.map((l) => (l === line ? { ...l, limit } : l))));
  const setKeep = (id: string, keep: number | null) => act(() => saveChoices(withChoice(id, { keepAtLeast: keep }), strategy === 'custom' ? lines : custom));
  const putBack = (id: string, change: Partial<Choice>) => act(() => saveChoices(withChoice(id, change), custom));

  const floorOn = year.values['funding.useCashBelowFloors'] === true;
  const flipFloor = (on: boolean) => act(async () => {
    const key = 'funding.useCashBelowFloors';
    const own = overrides.filter((o) => o.key === key && o.scope === 'scenario' && o.scenarioId === scenario.id);
    const inherited = resolveForLevel(ctx, overrides.filter((o) => !own.includes(o)), c.startTaxYear, 1).years[0].values[key];
    const at = { scope: 'scenario' as const, caseId: c.id, scenarioId: scenario.id, key };
    if (inherited === on) { if (own.length) await repo.overrides.clear({ ...at, fromTaxYear: null, toTaxYear: null, rules: false }); }
    else await repo.overrides.set({ ...at, value: on ? 1 : 0, fromTaxYear: null, toTaxYear: null, note: null, uprateBy: null });
  });

  // not drawn: property and other assets, plans held back, and plans left out
  const out: { key: string; name: string; why: string; action?: { label: string; run: () => void } }[] = [
    ...props.properties.map((p) => ({ key: p.id, name: p.name, why: 'Property is never drawn: only a sale you plan, in the scenario.' })),
    ...props.otherAssets.map((a) => ({ key: a.id, name: a.name, why: 'Not drawn: only a sale you plan.' })),
    ...held.filter((h) => !choiceOf(h.planId)?.excluded && plans.some((p) => p.id === h.planId)).map((h) => ({
      key: h.planId, name: planOf(h.planId).name, why: heldBackText(h.rule, h.until, scenario.name),
      action: { label: 'Draw on it', run: () => putBack(h.planId, { putBack: true, excluded: false }) },
    })),
    ...plans.filter((p) => choiceOf(p.id)?.excluded).map((p) => ({
      key: p.id, name: p.name, why: `You left it out of ${scenario.name}.`,
      action: { label: 'Put back', run: () => putBack(p.id, { excluded: false }) },
    })),
  ];

  const source = level === 'global'
    ? `${FUNDING_STRATEGY_LABELS[strategy]}: the adviser default, used by every case unless changed. Change it for this case or for ${scenario.name} alone.`
    : level === 'case' ? `${FUNDING_STRATEGY_LABELS[strategy]}: set for this case, so every scenario uses it unless one changes it.` : `${FUNDING_STRATEGY_LABELS[strategy]}: set for ${scenario.name} only.`;
  const firstShort = projection?.years.find((y) => (y.household.funding?.draws.length ?? 0) > 0 || y.household.unfundedShortfall > 0.5)?.year;

  return (
    <div className="font-[inherit] text-ink">
      <nav aria-label="Breadcrumb" className="text-[13px] text-ink-muted">
        <Link to={props.chartHref} className="text-brand hover:text-brand-hover">Cash flow</Link> <span aria-hidden="true">›</span> Draw order
      </nav>
      <div className="mt-1.5 flex flex-wrap items-start justify-between gap-4">
        <div className="flex-[1_1_420px]">
          <h1 className="text-2xl font-semibold">Draw order in {scenario.name}</h1>
          <p className="mt-1 max-w-[760px] text-sm leading-normal text-ink-3">
            When spending and tax are more than income, the gap is drawn from savings in this order, each year. The tax on every draw is worked out exactly, with the whole household’s tax, never a flat rate.
          </p>
        </div>
        {firstShort != null && (
          <Link to={props.yearHref(firstShort)} className="flex h-[38px] flex-none items-center rounded-lg border border-line-strong px-3.5 text-sm font-medium text-brand hover:text-brand-hover">
            See a year’s working →
          </Link>
        )}
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}

      <div className="mt-4 flex flex-wrap items-center gap-3.5 rounded-xl border border-[#EEF0F2] bg-surface-muted px-3.5 py-2.5">
        <span className="text-xs font-semibold uppercase tracking-[.06em] text-[#6B6B65]">Scenario</span>
        <div role="tablist" aria-label="Scenario" className="flex flex-wrap gap-1">
          {scenarios.map((s) => (
            <button
              key={s.id} type="button" role="tab" aria-selected={s.id === scenario.id} onClick={() => s.id !== scenario.id && navigate(props.pageHref(s.id))}
              className={`rounded-lg border px-3 py-1.5 text-[13px] ${s.id === scenario.id ? 'border-ink bg-ink text-white' : 'border-line-strong bg-surface text-ink-2'}`}
            >
              {s.name}
            </button>
          ))}
        </div>
        <span className="ml-auto text-[12.5px] text-ink-muted">Each scenario has its own order. A new scenario starts with a copy of Base’s.</span>
      </div>

      <section aria-label="Strategy" className="mt-4 rounded-[14px] border border-line px-5 py-4">
        <div className="flex flex-wrap items-start justify-between gap-3.5">
          <div>
            <h2 className="text-base font-semibold">Strategy</h2>
            <p className="mt-0.5 text-[13px] text-ink-muted">{source}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[13px] text-ink-3">Set it for</span>
            <div role="group" aria-label="Set the strategy for" className="flex gap-0.5 rounded-lg border border-line p-[3px]">
              {LEVELS.map((l) => (
                <button
                  key={l.id} type="button" aria-pressed={l.id === level} onClick={() => pickLevel(l.id)}
                  className={`rounded-md px-3 py-1.5 text-[13px] font-medium ${l.id === level ? 'bg-ink text-white' : 'text-ink-3 hover:text-ink'}`}
                >
                  {l.label}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div role="radiogroup" aria-label="Strategy" className="mt-3.5 flex flex-wrap gap-1.5">
          {STRATEGY_CHOICES.map((s) => (
            <button
              key={s.id} type="button" role="radio" aria-checked={s.id === strategy} onClick={() => pickStrategy(s.id)}
              className={`rounded-lg border px-[13px] py-[7px] text-[13.5px] font-medium ${s.id === strategy ? 'border-ink bg-ink text-white' : 'border-line-strong bg-surface text-ink-2'}`}
            >
              {s.label}
            </button>
          ))}
        </div>
        <p className="mt-2.5 rounded-lg bg-surface-muted px-3 py-2 text-[13.5px] leading-normal text-ink-2">{strategyText(strategy, `${Number((Number(year.values['bonds.allowanceRate'] ?? 0) * 100).toFixed(2))}%`)}</p>
      </section>

      <div className="mt-4 flex flex-wrap items-start gap-5">
        <section aria-label="The order" className="min-w-0 flex-[999_1_640px] overflow-hidden rounded-[14px] border border-line">
          <div className="flex flex-wrap items-baseline justify-between gap-3 px-[18px] pt-3.5 pb-2.5">
            <h2 className="text-base font-semibold">The order, plan by plan</h2>
            <span className="text-[12.5px] text-ink-muted">
              {strategy === 'custom' ? 'Custom: drag a plan, or use the arrows' : `From ${FUNDING_STRATEGY_LABELS[strategy]}: drag a plan, or use the arrows, to make your own`}
            </span>
          </div>
          {rows.length === 0 ? (
            <p className="border-t border-line-soft px-[18px] py-3 text-sm text-ink-muted">
              {plans.length === 0 ? 'No savings to draw on: the cash reserves pay what they can, then spending is left unpaid.' : 'Nothing in the order: only the cash reserves are drawn.'}
            </p>
          ) : (
            <ol aria-label="The order, plan by plan">
              {rows.map((r, i) => (
                <OrderItem
                  key={r.key} row={r} n={i + 1} plans={r.lines.map((l) => planOf(l.planId))} strategy={strategy} scenarioName={scenario.name} year={year}
                  keep={(id) => choiceOf(id)?.keepAtLeast ?? null}
                  onKeep={setKeep} onLimit={setLimit}
                  onUp={() => move(i, i - 1)} onDown={() => move(i, i + 1)} onLeaveOut={() => leaveOut(r)}
                  drag={{
                    onDragStart: () => setDragging(i), onDragEnd: () => setDragging(null),
                    onDragOver: (e: DragEvent) => e.preventDefault(),
                    onDrop: (e: DragEvent) => { e.preventDefault(); if (dragging != null) move(dragging, i); setDragging(null); },
                  }}
                />
              ))}
            </ol>
          )}
          <p className="border-t border-line-soft px-[18px] pt-2.5 pb-3.5 text-[12.5px] leading-normal text-ink-muted">
            A plan can appear more than once, each time up to a limit: the order stops at a limit and comes back to the plan further down. Pensions are only drawn from the owner’s minimum pension age. Moving or leaving out a plan makes the strategy Custom, starting from the order shown.
          </p>
        </section>

        <div className="flex min-w-0 flex-[1_1_340px] flex-col gap-4">
          {out.length > 0 && (
            <section aria-label="Not drawn" className="rounded-[14px] border border-line px-[18px] py-3.5">
              <h2 className="text-base font-semibold">Not drawn in a shortfall</h2>
              <ul className="mt-2">
                {out.map((o) => (
                  <li key={o.key} className="border-t border-line-soft py-2">
                    <p className="flex justify-between gap-2.5 text-[13.5px] font-medium">
                      {o.name}
                      {o.action && (
                        <button type="button" onClick={o.action.run} aria-label={`${o.action.label}: ${o.name}`} className="flex-none text-[13px] font-medium text-brand hover:text-brand-hover">
                          {o.action.label}
                        </button>
                      )}
                    </p>
                    <p className="mt-0.5 text-[12.5px] leading-snug text-ink-muted">{o.why}</p>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section aria-label="When savings run out" className="rounded-[14px] border border-[#F2C9C9] px-[18px] py-3.5">
            <h2 className="text-base font-semibold">When savings run out</h2>
            <p className="mt-1.5 text-[13px] leading-normal text-ink-2">
              Discretionary spending is left unpaid first, then essential. Whatever can’t be paid still shows in red on the chart, split the same way.
            </p>
            <div className="mt-2.5 flex flex-wrap gap-3 text-[12.5px] text-ink-2">
              <span className="flex items-center gap-1.5"><span className="size-3 rounded-[3px] bg-[#F09595]" />Discretionary not paid</span>
              <span className="flex items-center gap-1.5"><span className="size-3 rounded-[3px] bg-[#A32D2D]" />Essential not paid</span>
            </div>
            <label className="mt-3 flex items-start gap-2.5 text-[13px] leading-snug">
              <Switch className="mt-px" checked={floorOn} onCheckedChange={flipFloor} />
              Use the cash below its “keep at least” amounts before leaving spending unpaid
            </label>
          </section>

          <section aria-label="Pensions" className="rounded-[14px] border border-line px-[18px] py-3.5">
            <h2 className="text-base font-semibold">How pensions are drawn</h2>
            <ul className="mt-1.5 list-disc pl-[18px] text-[13px] leading-normal text-ink-2">
              <li>Money already crystallised first: all of it taxed as income.</li>
              <li>Then uncrystallised money, a quarter tax-free on each draw (as UFPLS), within the lump sum allowance.</li>
              <li>A plan with its own withdrawals in this scenario can still be topped up.</li>
              <li>A taxable draw triggers the money purchase annual allowance, from that year.</li>
            </ul>
          </section>
        </div>
      </div>

      <Compared {...props} strategy={strategy} hasCustom={custom.length > 0} />
      <p className="mt-3.5 text-xs text-ink-muted">The adviser default strategy is set in Settings and assumptions › Shortfall funding.</p>
    </div>
  );
}

function OrderItem({ row, n, plans, strategy, scenarioName, year, keep, onKeep, onLimit, onUp, onDown, onLeaveOut, drag }: {
  row: OrderRow; n: number; plans: DrawPlan[]; strategy: FundingStrategy; scenarioName: string; year: ReturnType<typeof resolveForLevel>['years'][number];
  keep: (id: string) => number | null; onKeep: (id: string, v: number | null) => void; onLimit: (l: OrderLine, limit: FundingLimit) => void;
  onUp: () => void; onDown: () => void; onLeaveOut: () => void;
  drag: { onDragStart: () => void; onDragEnd: () => void; onDragOver: (e: DragEvent) => void; onDrop: (e: DragEvent) => void };
}) {
  const p = plans[0];
  const together = plans.length > 1;
  const name = plans.map((x) => x.name).join(' and ');
  const isCash = p.kind === 'cash' && p.keepAtLeast !== undefined;
  const limitText = p.kind === 'cash' ? 'Above what it keeps' : limitLabel(row.limit, year);
  const badge = p.kind === 'cash' ? 'bg-brand-soft text-brand' : row.limit === 'all' ? 'bg-surface-sunken text-ink-2' : row.limit === 'naturalIncome' ? 'bg-[#FFF3D6] text-[#6B4A0B]' : 'bg-info-soft text-[#1E4E8C]';
  const meta = together ? 'Pensions · from each one’s minimum pension age' : p.meta;
  const tax = together ? 'Evened out: each draw comes from whoever has the lower taxable income that year' : p.tax;
  const limits = LIMITS_FOR_KIND[p.kind];
  return (
    <li draggable onDragStart={drag.onDragStart} onDragEnd={drag.onDragEnd} onDragOver={drag.onDragOver} onDrop={drag.onDrop}
      className="grid grid-cols-[22px_30px_minmax(0,1fr)_auto] items-start gap-2.5 border-t border-line-soft bg-surface px-[18px] py-[11px]"
    >
      <svg aria-hidden="true" width="14" height="20" viewBox="0 0 14 20" className="mt-1 cursor-grab text-[#9CA3AF]"><g fill="currentColor"><circle cx="4" cy="4" r="1.5" /><circle cx="10" cy="4" r="1.5" /><circle cx="4" cy="10" r="1.5" /><circle cx="10" cy="10" r="1.5" /><circle cx="4" cy="16" r="1.5" /><circle cx="10" cy="16" r="1.5" /></g></svg>
      <span className="flex size-[26px] items-center justify-center rounded-full bg-ink text-[12.5px] font-semibold text-white tabular-nums">{n}</span>
      <div className="min-w-0">
        <p className="flex flex-wrap items-baseline gap-2 text-sm font-medium">
          {name}<span className={`rounded-[5px] px-[7px] py-px text-xs font-medium ${badge}`}>{limitText}</span>
        </p>
        <p className="mt-0.5 text-[12.5px] text-ink-muted tabular-nums">{meta}</p>
        <p className="mt-0.5 text-[12.5px] text-ink-2">{tax}</p>
        {isCash && <KeepField plan={p} value={keep(p.id)} scenarioName={scenarioName} onSave={onKeep} />}
        {strategy === 'custom' && !together && limits.length > 1 && (
          <div className="mt-1.5 flex items-center gap-2">
            <label htmlFor={`lim-${row.key}`} className="text-[12.5px] text-ink-3">Draw</label>
            <NativeSelect id={`lim-${row.key}`} className="h-[30px] w-auto text-[13px]" value={row.limit} onChange={(e) => onLimit(row.lines[0], e.target.value as FundingLimit)}>
              {limits.map((l) => <option key={l} value={l}>{limitLabel(l, year)}</option>)}
            </NativeSelect>
          </div>
        )}
      </div>
      <div className="flex items-center gap-1">
        <button type="button" onClick={onUp} aria-label={`Move ${name} up`} className="size-[30px] rounded-[7px] border border-line bg-surface text-ink-2">↑</button>
        <button type="button" onClick={onDown} aria-label={`Move ${name} down`} className="size-[30px] rounded-[7px] border border-line bg-surface text-ink-2">↓</button>
        <button type="button" onClick={onLeaveOut} aria-label={`Leave out ${name}`} className="h-[30px] rounded-[7px] border border-line bg-surface px-2.5 text-[12.5px] text-ink-2">Leave out</button>
      </div>
    </li>
  );
}

/** "Keep at least": the account's own, changed here for this scenario only. Saved when the box is left. */
function KeepField({ plan, value, scenarioName, onSave }: { plan: DrawPlan; value: number | null; scenarioName: string; onSave: (id: string, v: number | null) => void }) {
  const shown = value ?? plan.keepAtLeast ?? 0;
  const [text, setText] = useState(String(shown));
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setText(String(shown)), [shown]);
  const id = `floor-${plan.id}`;
  const commit = () => {
    const v = text.trim() === '' ? (plan.keepAtLeast ?? 0) : parseMoney(text);
    if (v == null || Number.isNaN(v) || v < 0) return setError('Enter an amount of £0 or more');
    setError(null);
    if (v === shown) return;
    onSave(plan.id, v === (plan.keepAtLeast ?? 0) ? null : v);
  };
  return (
    <div className="mt-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor={id} className="text-[12.5px] text-ink-3">Keep at least</label>
        <div className="w-[110px]">
          <MoneyInput id={id} className="h-[30px]" value={text} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && commit()} aria-invalid={error ? true : undefined} />
        </div>
        <span className="text-xs text-ink-muted">from the account; change it here for {scenarioName} only</span>
      </div>
      {error && <p role="alert" className="mt-1 text-xs text-danger">{error}</p>}
    </div>
  );
}

/** Each strategy on the scenario: the projection run with each one (today's money). */
function Compared({ caseRecord: c, scenario, people, overrides, projection, projectWith, endAge: age, strategy, hasCustom }: Props & { strategy: FundingStrategy; hasCustom: boolean }) {
  const client = people.find((p) => p.isClient) ?? null;
  const [outcomes, setOutcomes] = useState<Partial<Record<FundingStrategy, StrategyOutcome>> | null>(null);
  useEffect(() => {
    setOutcomes(null);
    // after the page has drawn: each run takes a moment
    const t = setTimeout(() => {
      const mine = overrides.filter((o) => !(o.key === 'funding.strategy' && o.caseId === c.id));
      const res: Partial<Record<FundingStrategy, StrategyOutcome>> = {};
      for (const s of STRATEGY_CHOICES) {
        if (s.id === 'custom' && !hasCustom) continue;
        const p = s.id === strategy ? projection : projectWith([...mine, strategyRow(c.id, scenario.id, strategySettingValue(s.id))]);
        if (p) res[s.id] = strategyOutcome(p, client?.id ?? null);
      }
      setOutcomes(res);
    }, 0);
    return () => clearTimeout(t);
  }, [overrides, projection, strategy, hasCustom]); // eslint-disable-line react-hooks/exhaustive-deps

  const done = outcomes ? Object.values(outcomes) : [];
  // the least tax, when one strategy has it
  const low = done.length > 1 ? Math.min(...done.map((o) => o!.tax)) : null;
  const leastTax = low != null && done.filter((o) => Math.abs(o!.tax - low) < 0.5).length === 1 ? low : null;
  return (
    <section aria-label="Strategies compared" className="mt-4 overflow-x-auto rounded-[14px] border border-line">
      <div className="px-[18px] pt-3.5 pb-1.5">
        <h2 className="text-base font-semibold">Each strategy on {scenario.name}</h2>
        <p className="mt-0.5 text-[12.5px] text-ink-muted">The projection runs every strategy, so you can see what changing it would do. Today’s money.</p>
      </div>
      <table className="w-full min-w-[720px] border-collapse text-[13px] tabular-nums">
        <thead>
          <tr className="text-left text-xs text-ink-muted">
            <th className="px-3 py-2 font-medium whitespace-nowrap">Strategy</th>
            <th className="px-3 py-2 font-medium whitespace-nowrap">Tax and CGT over the plan</th>
            <th className="px-3 py-2 font-medium whitespace-nowrap">{client && age != null ? `Savings left when ${client.firstName} is ${age}` : 'Savings left at the end'}</th>
            <th className="px-3 py-2 font-medium whitespace-nowrap">Spending not paid</th>
            <th className="px-3 py-2"><span className="sr-only">Note</span></th>
          </tr>
        </thead>
        <tbody>
          {STRATEGY_CHOICES.map((s) => {
            const o = outcomes?.[s.id];
            const on = s.id === strategy;
            const note = !o ? (s.id === 'custom' && !hasCustom ? 'Shown once you change the order' : outcomes ? '' : 'Working it out…')
              : o.unpaidFrom != null ? `Spending not paid from ${taxYearLabel(o.unpaidFrom)}`
                : leastTax != null && Math.abs(o.tax - leastTax) < 0.5 ? 'Least tax over the plan' : '';
            return (
              <tr key={s.id} className={`border-t border-line-soft align-top ${on ? 'bg-[#F3F8F5]' : 'bg-surface'}`}>
                <td className={`px-3 py-[9px] ${on ? 'font-semibold' : ''}`}>{s.label}</td>
                <td className="px-3 py-[9px]">{o ? formatPounds(o.tax) : '–'}</td>
                <td className="px-3 py-[9px]">{o ? formatPounds(o.left) : '–'}</td>
                <td className={`px-3 py-[9px] ${o && o.unpaid < 0.5 ? 'text-[#14532D]' : 'text-ink-muted'}`}>{o ? (o.unpaid < 0.5 ? 'None' : formatPounds(o.unpaid)) : '–'}</td>
                <td className="px-3 py-[9px] text-ink-muted">{note}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

/** A scenario-level funding.strategy row, for running the scenario with a strategy. */
function strategyRow(caseId: string, scenarioId: string, value: number): AssumptionOverride {
  const now = new Date(0).toISOString();
  return {
    id: `00000000-0000-4000-8000-${String(value).padStart(12, '0')}`, ownerId: '00000000-0000-4000-8000-000000000000', scope: 'scenario', caseId, scenarioId,
    key: 'funding.strategy', value, fromTaxYear: null, toTaxYear: null, note: null, uprateBy: null, createdAt: now, updatedAt: now,
  };
}
