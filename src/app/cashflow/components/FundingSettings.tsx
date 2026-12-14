import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import {
  CONFIG_REGISTRY, FUNDING_STRATEGY_LABELS, strategyFromSetting, strategySettingValue,
  type AssumptionOverride, type FundingKey, type FundingStrategy, type OverrideLevel, type ResolvedConfig,
} from '@calc/core/cashflow';
import { AffixInput, MoneyInput, Switch } from '../../kit';
import { toRepositoryError } from '../data/errors';
import { useRepository } from '../data/RepositoryProvider';
import { useLoad } from '../hooks/useLoad';
import { STRATEGY_CHOICES, STRATEGY_SHORT, holdBackText, minimumPensionAgeText, strategyStepText } from '../funding';
import { parseInput, resolveForLevel, rowsAtLevel, type LevelContext } from '../settings';

/** A case (or one of its scenarios) with its own strategy, linked to its Draw order page. */
export interface OwnStrategy { id: string; label: string; href: string; strategy: FundingStrategy }

interface Props {
  ctx: LevelContext;
  overrides: AssumptionOverride[];
  firstYear: number;
  resolved: ResolvedConfig;
  reload: () => void;
  /** Adviser defaults: loads the cases that set their own strategy. */
  ownStrategies?: () => Promise<OwnStrategy[]>;
  /** In a case, the level buttons switch the whole of Settings to that level. */
  onLevel?: (level: OverrideLevel) => void;
  /** In a case: the open scenario's Draw order page. */
  drawOrderHref?: string;
}

const LEVELS: { id: OverrideLevel; label: string }[] = [
  { id: 'global', label: 'Adviser default' }, { id: 'case', label: 'A case' }, { id: 'scenario', label: 'A scenario' },
];

const box = 'rounded-[14px] border border-line px-5 py-4';

/**
 * Settings › Shortfall funding (FAT-113, the Settings board): the strategy, what cash keeps, the held-back rules
 * and using cash below its floors. Each change is an override at this level for every year; choosing what the
 * level would inherit anyway removes this level's override.
 */
export function FundingSettings({ ctx, overrides, firstYear, resolved, reload, ownStrategies: loadOwn, onLevel, drawOrderHref }: Props) {
  const repo = useRepository();
  const own = useLoad<OwnStrategy[]>(() => (loadOwn ? loadOwn() : Promise.resolve([])), [overrides]);
  const ownStrategies = own.status === 'ready' ? own.data : [];
  const year = resolved.years[0];
  const [shownLevel, setShownLevel] = useState<OverrideLevel>(ctx.level);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setShownLevel(ctx.level), [ctx.level]);

  const value = (key: FundingKey) => year.values[key];
  const strategy = strategyFromSetting(Number(value('funding.strategy')));

  async function set(key: FundingKey, v: number) {
    setError(null);
    const own = rowsAtLevel(overrides, ctx, key);
    const without = overrides.filter((o) => !own.includes(o));
    const inherited = resolveForLevel(ctx, without, firstYear, 1).years[0].values[key];
    const where = { scope: ctx.level, caseId: ctx.level === 'global' ? null : ctx.caseId, scenarioId: ctx.level === 'scenario' ? ctx.scenarioId : null, key };
    try {
      if (Number(inherited) === v) {
        if (own.length) await repo.overrides.clear({ ...where, fromTaxYear: null, toTaxYear: null, rules: false });
      } else {
        await repo.overrides.set({ ...where, value: v, fromTaxYear: null, toTaxYear: null, note: null, uprateBy: null });
      }
      reload();
    } catch (e) {
      setError(toRepositoryError(e).message);
    }
  }

  const levelText = shownLevel === ctx.level
    ? { global: 'Your defaults, for every client.', case: 'This case: every scenario in it uses these unless one changes them.', scenario: 'This scenario only.' }[ctx.level]
    : shownLevel === 'global'
      ? 'Your defaults, for every client: in Settings from your account menu.'
      : `On a ${shownLevel === 'case' ? 'case' : 'scenario'}’s Draw order page: “Set it for: This ${shownLevel === 'case' ? 'case' : 'scenario'}”.${onLevel ? '' : ' Shown here for reference.'}`;
  const intro = ctx.level === 'global'
    ? 'How a shortfall is paid for when spending and tax are more than income. These are your defaults for every client. A case or a scenario can change the strategy and the plan order on its Draw order page.'
    : <>How a shortfall is paid for when spending and tax are more than income. Set here for {ctx.level === 'case' ? 'this case' : 'this scenario'}. The plan order is on the scenario’s {drawOrderHref ? <Link to={drawOrderHref} className="font-medium text-brand hover:text-brand-hover">Draw order page</Link> : 'Draw order page'}.</>;
  const used = ctx.level === 'global'
    ? 'Every case uses this unless it sets its own.'
    : ctx.level === 'case' ? 'Every scenario in this case uses this unless it sets its own.' : 'Used in this scenario only.';

  const steps = strategyStepText(strategy, year);
  const holds = holdBackText(year);
  const floorOn = value('funding.useCashBelowFloors') === true;

  return (
    <div className="max-w-[1040px]">
      <h2 className="text-2xl font-semibold text-ink">Shortfall funding</h2>
      <p className="mt-1 max-w-[760px] text-sm leading-normal text-ink-3">{intro}</p>
      {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}

      <div className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-[#EEF0F2] bg-surface-muted px-3.5 py-2.5">
        <span className="text-xs font-semibold uppercase tracking-[.06em] text-[#6B6B65]">Level</span>
        <div role="group" aria-label="Level" className="flex gap-0.5 rounded-lg border border-line bg-surface p-[3px]">
          {LEVELS.map((l) => (
            <button
              key={l.id} type="button" aria-pressed={l.id === shownLevel}
              onClick={() => (onLevel ? onLevel(l.id) : setShownLevel(l.id))}
              className={`rounded-md px-3 py-1.5 text-[13px] font-medium ${l.id === shownLevel ? 'bg-ink text-white' : 'text-ink-3 hover:text-ink'}`}
            >
              {l.label}
            </button>
          ))}
        </div>
        <span className="text-[12.5px] text-ink-3">{levelText}</span>
      </div>

      <section aria-label="Default strategy" className={`mt-4 ${box}`}>
        <h3 className="text-base font-semibold text-ink">{ctx.level === 'global' ? 'Default strategy' : 'Strategy'}</h3>
        <p className="mt-0.5 text-[13px] text-ink-muted">{used}</p>
        {ownStrategies.length > 0 && (
          <div className="mt-2 text-[13px] text-ink-muted">
            <p>Cases with their own strategy, each linked to its Draw order page:</p>
            <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
              {ownStrategies.map((o) => <li key={o.id}><Link to={o.href} className="font-medium text-brand hover:text-brand-hover">{o.label}</Link></li>)}
            </ul>
          </div>
        )}
        <div role="radiogroup" aria-label={ctx.level === 'global' ? 'Default strategy' : 'Strategy'} className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(210px,1fr))] gap-2">
          {STRATEGY_CHOICES.map((s) => {
            const on = s.id === strategy;
            return (
              <button
                key={s.id} type="button" role="radio" aria-checked={on} onClick={() => !on && set('funding.strategy', strategySettingValue(s.id))}
                className={`flex flex-col justify-start rounded-[10px] border px-3 py-2.5 text-left text-ink ${on ? 'border-brand bg-brand-nav' : 'border-line bg-surface hover:border-line-strong'}`}
              >
                <span className="flex justify-between gap-2 text-sm font-semibold">
                  {s.label}
                  {s.id === 'tax_efficient' && <span className="text-[11.5px] font-medium text-brand">Default</span>}
                </span>
                <span className="mt-0.5 block text-[12.5px] leading-snug text-ink-3">{STRATEGY_SHORT[s.id]}</span>
              </button>
            );
          })}
        </div>
        {strategy === 'custom' ? (
          <div className="mt-3.5 rounded-[10px] bg-surface-muted px-3.5 py-3">
            <p className="text-[13.5px] font-semibold text-ink">Custom: the order is set on each scenario</p>
            <p className="mt-1 text-[13px] leading-normal text-ink-2">
              A custom order lists a case’s own plans, so it can’t be set here. Each scenario using Custom starts from every plan its clients can draw on, in the Standard order, and you change it on its Draw order page.
            </p>
            {ctx.level === 'global' ? (
              ownStrategies.some((o) => o.strategy === 'custom') && (
                <p className="mt-2 text-[13px] text-ink-2">
                  Using Custom now:{' '}
                  {ownStrategies.filter((o) => o.strategy === 'custom').map((o, i) => (
                    <span key={o.id}>{i > 0 && ' · '}<Link to={o.href} className="font-medium text-brand hover:text-brand-hover">{o.label}</Link></span>
                  ))}
                </p>
              )
            ) : drawOrderHref && (
              <p className="mt-2 text-[13px]"><Link to={drawOrderHref} className="font-medium text-brand hover:text-brand-hover">Open the Draw order page</Link></p>
            )}
          </div>
        ) : (
        <div className="mt-3.5 rounded-[10px] bg-surface-muted px-3.5 py-3">
          <p className="text-[13.5px] font-semibold text-ink">{FUNDING_STRATEGY_LABELS[strategy]}: the order, by type of plan</p>
          <ol aria-label={`${FUNDING_STRATEGY_LABELS[strategy]}: the order`} className="mt-2 grid gap-1.5">
            {steps.map((x, i) => (
              <li key={i} className="flex items-baseline gap-2.5 text-[13.5px] leading-normal">
                <span className="flex size-[22px] flex-none items-center justify-center rounded-full bg-ink text-[11.5px] font-semibold text-white tabular-nums">{i + 1}</span>
                <span><strong className="font-semibold">{x.what}</strong> <span className="text-ink-3">{x.how}</span></span>
              </li>
            ))}
          </ol>
          <p className="mt-2.5 text-[12.5px] text-ink-muted">
            Within a step, plans are taken in turn: the person with the shortfall first, then by plan name. On a scenario’s Draw order page each step lists the actual plans.
          </p>
        </div>
        )}
      </section>

      <section aria-label="What cash keeps" className={`mt-4 ${box}`}>
        <h3 className="text-base font-semibold text-ink">What cash keeps</h3>
        <div className="mt-3 grid gap-3.5 sm:grid-cols-2">
          <AmountField
            id="reserve-floor" label="Cash reserve: keep at least" fundingKey="funding.reserveFloor" current={Number(value('funding.reserveFloor'))}
            hint={`Each client’s cash reserve, where surpluses are saved.${ctx.level === 'global' ? ' A case can change it.' : ''}`} onSave={set}
          />
          <AmountField
            id="reserve-months" label="Or months of essential spending" fundingKey="funding.reserveFloorMonths" current={Number(value('funding.reserveFloorMonths'))}
            hint="The higher of the two is kept. It rises with the year’s essential spending." onSave={set} suffix="months"
          />
        </div>
        <p className="mt-3 rounded-lg bg-surface-muted px-3 py-2 text-[13px] leading-normal text-ink-2">
          Cash accounts keep their own amount: “Keep at least this much here” on each account (Assets). A scenario can change it on its Draw order page.
        </p>
      </section>

      <section aria-label="Held back" className={`mt-4 ${box}`}>
        <h3 className="text-base font-semibold text-ink">Held back from a shortfall</h3>
        <p className="mt-0.5 text-[13px] text-ink-muted">A plan held back is left out of every strategy until the reason ends. A scenario can still draw on it by putting it back.</p>
        <ul className="mt-2.5">
          {holds.map((h) => {
            const key = h.key;
            return (
              <li key={h.title} className="flex items-start justify-between gap-4 border-t border-line-soft py-2.5">
                <span>
                  <span className="block text-sm font-medium text-ink">{h.title}</span>
                  <span className="mt-0.5 block text-[12.5px] leading-snug text-ink-muted">{h.why}</span>
                </span>
                {key ? (
                  <Switch aria-label={h.title} checked={value(key) === true} onCheckedChange={(on) => set(key, on ? 1 : 0)} />
                ) : (
                  <span className="flex-none rounded-md bg-surface-sunken px-2 py-0.5 text-[12.5px] text-ink-muted">Always</span>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <section aria-label="Pensions" className={box}>
          <h3 className="text-base font-semibold text-ink">Pensions</h3>
          <ul className="mt-2 list-disc pl-[18px] text-[13px] leading-relaxed text-ink-2">
            <li>Only from the owner’s minimum pension age ({minimumPensionAgeText(resolved.years)}, or a protected age).</li>
            <li>Crystallised money first, taxed as income; then uncrystallised, a quarter tax-free on each draw, within the lump sum allowance.</li>
            <li>A taxable draw triggers the money purchase annual allowance.</li>
            <li>Pots with withdrawals planned in a scenario can be topped up.</li>
          </ul>
        </section>
        <section aria-label="When savings run out" className="rounded-[14px] border border-[#F2C9C9] px-5 py-4">
          <h3 className="text-base font-semibold text-ink">When savings run out</h3>
          <p className="mt-2 text-[13px] leading-relaxed text-ink-2">
            Discretionary spending is left unpaid first, then essential. What can’t be paid is shown in red on the chart and in the year’s detail, split into discretionary and essential.
          </p>
          <label className="mt-2.5 flex items-start gap-2.5 text-[13px] leading-snug text-ink">
            <Switch className="mt-px" checked={floorOn} onCheckedChange={(on) => set('funding.useCashBelowFloors', on ? 1 : 0)} />
            Use cash below what it keeps before leaving spending unpaid
          </label>
        </section>
      </div>
      <p className="mt-3.5 text-xs text-ink-muted">
        Changes apply to every {ctx.level === 'global' ? 'case using the default' : ctx.level === 'case' ? 'scenario using the case’s choice' : 'year of this scenario'} the next time it’s opened. The projection shows each strategy’s effect on the scenario’s Draw order page.
      </p>
    </div>
  );
}

/** A £ or months setting, saved when the box is left. */
function AmountField({ id, label, hint, fundingKey, current, suffix, onSave }: {
  id: string; label: string; hint: string; fundingKey: FundingKey; current: number; suffix?: string; onSave: (key: FundingKey, v: number) => Promise<void>;
}) {
  const [text, setText] = useState(String(current));
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setText(String(current)), [current]);
  const commit = () => {
    const r = parseInput(CONFIG_REGISTRY[fundingKey], text);
    if ('error' in r) return setError(r.error);
    setError(null);
    if (r.value !== current) void onSave(fundingKey, r.value);
  };
  const props = {
    id, value: text, onChange: (e: React.ChangeEvent<HTMLInputElement>) => setText(e.target.value), onBlur: commit,
    onKeyDown: (e: React.KeyboardEvent) => e.key === 'Enter' && commit(), 'aria-invalid': error ? true : undefined,
    'aria-describedby': `${id}-hint`,
  };
  return (
    <div>
      <label htmlFor={id} className="block text-[13px] font-medium text-ink">{label}</label>
      <div className="mt-1">{suffix ? <AffixInput suffix={suffix} {...props} /> : <MoneyInput {...props} />}</div>
      {error ? <p role="alert" className="mt-1 text-xs text-danger">{error}</p> : <p id={`${id}-hint`} className="mt-1 text-xs text-ink-muted">{hint}</p>}
    </div>
  );
}
