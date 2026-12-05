import { useMemo, useState, type FormEvent } from 'react';
import {
  CONFIG_REGISTRY, UPRATE_METHODS, UPRATE_METHOD_LABELS, canHaveUpratingRule, describeShippedUprating, taxYearLabel,
  type AssumptionOverride, type ConfigKey, type ConfigUnit, type ConfigValue, type UprateMethod,
} from '@calc/core/cashflow';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Popover, PopoverAnchor, PopoverContent } from '../../components/ui/popover';
import { Switch } from '../../components/ui/switch';
import { toRepositoryError } from '../data/errors';
import { useRepository } from '../data/RepositoryProvider';
import {
  SETTINGS_YEARS, VALUE_LABELS, allowedText, cellState, formatCell, isOverriddenSource, parseInput, parseRuleRate, publishedWarning,
  resolveForLevel, ruleRoundingText, settingGroups, toInput, type CellKind, type CellState, type LevelContext,
} from '../settings';
import { card } from '../styles';
import { NativeSelect } from './form';

interface Props {
  ctx: LevelContext;
  overrides: AssumptionOverride[];
  firstYear: number;
  reload: () => void;
}

const SPANS = [10, 20, 30, SETTINGS_YEARS];
const ALL = 'all';
const KIND_CLASSES: Record<CellKind, string> = {
  own: 'bg-amber-200/70 font-semibold text-[#1a1a18]',
  inherited: 'bg-amber-50 text-[#1a1a18]',
  ownRule: 'bg-sky-200/70 font-semibold text-[#1a1a18]',
  inheritedRule: 'bg-sky-50 text-[#1a1a18]',
  default: 'text-[#5a5a54]',
};

type Editing = { key: ConfigKey; year: number } | null;

/** The following year as shown now, for "This year only" (FAT-147). undefined past the last row. */
type NextYear = { year: number; value: ConfigValue; byRule: boolean } | undefined;

/** Tax years as rows, settings as columns. Click a cell to set one year, fill forward, or reset. */
export function YearGrid({ ctx, overrides, firstYear, reload }: Props) {
  const groups = useMemo(() => settingGroups(), []);
  const [span, setSpan] = useState(20);
  const [show, setShow] = useState(groups[0].name);
  const [onlyOverridden, setOnlyOverridden] = useState(false);
  const [editing, setEditing] = useState<Editing>(null);

  const resolved = useMemo(() => resolveForLevel(ctx, overrides, firstYear, span), [ctx, overrides, firstYear, span]);
  const years = resolved.years;
  const isOverridden = (key: ConfigKey) => years.some((y) => isOverriddenSource(y.sources[key].kind));
  const shownGroups = groups
    .filter((g) => show === ALL || g.name === show)
    .map((g) => ({ ...g, keys: onlyOverridden ? g.keys.filter(isOverridden) : g.keys }))
    .filter((g) => g.keys.length > 0);
  const columns = shownGroups.flatMap((g) => g.keys);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-4 text-sm">
        <div className="flex items-center gap-2">
          <label htmlFor="grid-show" className="text-[#8a8a84]">
            Show
          </label>
          <NativeSelect id="grid-show" className="w-56" value={show} onChange={(e) => setShow(e.target.value)}>
            {groups.map((g) => (
              <option key={g.name} value={g.name}>
                {g.name}
              </option>
            ))}
            <option value={ALL}>All settings</option>
          </NativeSelect>
        </div>
        <div className="flex items-center gap-2">
          <label htmlFor="grid-span" className="text-[#8a8a84]">
            Years to show
          </label>
          <NativeSelect id="grid-span" className="w-20" value={span} onChange={(e) => setSpan(Number(e.target.value))}>
            {SPANS.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="flex items-center gap-2">
          <Switch id="grid-only-overridden" checked={onlyOverridden} onCheckedChange={setOnlyOverridden} />
          <Label htmlFor="grid-only-overridden" className="text-[#8a8a84]">
            Only overridden
          </Label>
        </div>
      </div>

      <p className="flex flex-wrap gap-4 text-xs text-[#8a8a84]">
        <span><span className={`inline-block w-3 h-3 mr-1 align-middle rounded-sm ${KIND_CLASSES.own}`} />Overridden here</span>
        <span><span className={`inline-block w-3 h-3 mr-1 align-middle rounded-sm border border-amber-200 ${KIND_CLASSES.inherited}`} />Overridden at a lower level</span>
        <span><span className={`inline-block w-3 h-3 mr-1 align-middle rounded-sm ${KIND_CLASSES.ownRule}`} />Uprating rule set here</span>
        <span><span className={`inline-block w-3 h-3 mr-1 align-middle rounded-sm border border-sky-200 ${KIND_CLASSES.inheritedRule}`} />Uprating rule at a lower level</span>
        <span>Hover a cell to see where its value comes from. Click to change it.</span>
      </p>

      <div className={`${card} max-h-[36rem] overflow-auto`}>
        {shownGroups.length === 0 ? (
          <p className="px-4 py-4 text-sm text-[#8a8a84]">Nothing is overridden in this group.</p>
        ) : (
          <table aria-label="Year-by-year settings" className="text-sm border-separate border-spacing-0">
            <thead className="sticky top-0 z-20 bg-[#f7f7f5]">
              {show === ALL && (
                <tr>
                  <td className="sticky left-0 z-30 bg-[#f7f7f5]" />
                  {shownGroups.map((g) => (
                    <th key={g.name} scope="colgroup" colSpan={g.keys.length} className="px-2 pt-2 text-left font-semibold text-[#1a1a18] border-l border-black/10 whitespace-nowrap">
                      {g.name}
                    </th>
                  ))}
                </tr>
              )}
              <tr>
                <th scope="col" className="sticky left-0 z-30 bg-[#f7f7f5] px-4 py-2 text-left align-bottom font-medium text-[#8a8a84] whitespace-nowrap">
                  Tax year
                </th>
                {columns.map((key) => (
                  <th key={key} scope="col" className="px-2 py-2 text-right align-bottom font-medium text-[#8a8a84] min-w-24 max-w-36">
                    {CONFIG_REGISTRY[key].label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {years.map((y, i) => (
                <tr key={y.year}>
                  <th scope="row" className="sticky left-0 z-10 bg-white px-4 py-1 text-left font-normal tabular-nums text-[#1a1a18] border-t border-black/5 whitespace-nowrap">
                    {taxYearLabel(y.year)}
                  </th>
                  {columns.map((key) => (
                    <td key={key} className="border-t border-black/5 p-0.5">
                      <Cell
                        settingKey={key}
                        year={y.year}
                        state={cellState(y, key, ctx.level, overrides, ctx)}
                        value={y.values[key]}
                        next={years[i + 1] && { year: years[i + 1].year, value: years[i + 1].values[key], byRule: years[i + 1].sources[key].kind === 'rule' }}
                        ctx={ctx}
                        open={editing?.key === key && editing.year === y.year}
                        onOpen={() => setEditing({ key, year: y.year })}
                        onClose={() => setEditing(null)}
                        onSaved={() => {
                          setEditing(null);
                          reload();
                        }}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

function Cell({
  settingKey, year, state, value, next, ctx, open, onOpen, onClose, onSaved,
}: {
  settingKey: ConfigKey;
  year: number;
  state: CellState;
  value: ConfigValue;
  next: NextYear;
  ctx: LevelContext;
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  onSaved: () => void;
}) {
  const def = CONFIG_REGISTRY[settingKey];
  const text = formatCell(value, def.unit);
  const button = (
    <button
      type="button"
      onClick={onOpen}
      title={state.source}
      data-kind={state.kind}
      aria-label={`${def.label}, ${taxYearLabel(year)}: ${state.text}`}
      className={`w-full rounded px-2 py-1 text-right tabular-nums whitespace-nowrap hover:ring-1 hover:ring-[#1a1a18]/30 ${KIND_CLASSES[state.kind]}`}
    >
      {text}
    </button>
  );
  if (!open) return button;
  return (
    <Popover open onOpenChange={(o) => !o && onClose()}>
      <PopoverAnchor asChild>{button}</PopoverAnchor>
      <PopoverContent className="w-96 max-h-[80vh] overflow-y-auto" align="end">
        <CellEditor settingKey={settingKey} year={year} state={state} value={value} next={next} ctx={ctx} onSaved={onSaved} />
      </PopoverContent>
    </Popover>
  );
}

function CellEditor({
  settingKey, year, state, value, next, ctx, onSaved,
}: {
  settingKey: ConfigKey;
  year: number;
  state: CellState;
  value: ConfigValue;
  next: NextYear;
  ctx: LevelContext;
  onSaved: () => void;
}) {
  const repo = useRepository();
  const def = CONFIG_REGISTRY[settingKey];
  const start = state.own ? state.own.value : typeof value === 'boolean' ? Number(value) : value;
  const ruleable = canHaveUpratingRule(settingKey);
  const [method, setMethod] = useState<UprateMethod>(state.ownRule?.uprateBy ?? 'cpi');
  const [rate, setRate] = useState(state.ownRule?.uprateBy === 'fixed' ? toInput('rate', state.ownRule.value) : '');
  const [text, setText] = useState(start == null ? '' : toInput(def.unit, start));
  const [note, setNote] = useState(state.own?.note ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const target = {
    scope: ctx.level,
    caseId: ctx.level === 'global' ? null : ctx.caseId,
    scenarioId: ctx.level === 'scenario' ? ctx.scenarioId : null,
    key: settingKey,
  };

  async function run(fn: () => Promise<unknown>) {
    setError(null);
    setBusy(true);
    try {
      await fn();
      onSaved();
    } catch (e) {
      setError(toRepositoryError(e).message);
    } finally {
      setBusy(false);
    }
  }

  function setValue(toTaxYear: number | null) {
    const parsed = parseInput(def, text);
    if ('error' in parsed) {
      setError(parsed.error);
      return;
    }
    void run(() => repo.overrides.set({ ...target, value: parsed.value, fromTaxYear: year, toTaxYear, note: note.trim() || null }));
  }

  function setRule() {
    let ruleValue = 0;
    if (method === 'fixed') {
      const parsed = parseRuleRate(settingKey, rate);
      if ('error' in parsed) {
        setError(parsed.error);
        return;
      }
      ruleValue = parsed.value;
    }
    void run(() => repo.overrides.set({ ...target, value: ruleValue, uprateBy: method, fromTaxYear: year, toTaxYear: null, note: note.trim() || null }));
  }
  const warning = ruleable ? publishedWarning(settingKey, year, null) : null;

  const inputId = `cell-${settingKey}-${year}`;
  return (
    <form className="space-y-3 text-sm" onSubmit={(e: FormEvent) => (e.preventDefault(), setValue(year))}>
      <div>
        <p className="font-medium text-[#1a1a18]">
          {def.label}, {taxYearLabel(year)}
        </p>
        <p className="text-xs text-[#8a8a84]">{state.source}</p>
      </div>
      <div className="space-y-1">
        <Label htmlFor={inputId}>{VALUE_LABELS[def.unit]}</Label>
        {def.unit === 'flag' ? (
          <NativeSelect id={inputId} value={text} onChange={(e) => setText(e.target.value)}>
            <option value="yes">Yes</option>
            <option value="no">No</option>
          </NativeSelect>
        ) : (
          <Input id={inputId} inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} autoFocus />
        )}
        <p className="text-xs text-[#8a8a84]">{allowedText(def)}</p>
      </div>
      <div className="space-y-1">
        <Label htmlFor={`${inputId}-note`}>Note (optional)</Label>
        <Input id={`${inputId}-note`} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      <p className="text-xs text-[#8a8a84]">
        <strong>This year only</strong>: {thisYearOnlyText(def.unit, next)}{' '}
        <strong>From this year onwards</strong>: the same value in every later year.
      </p>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" disabled={busy}>
          This year only
        </Button>
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setValue(null)}>
          From this year onwards
        </Button>
      </div>
      {state.own && (
        <div className="flex flex-wrap gap-2 border-t border-black/5 pt-3">
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => run(() => repo.overrides.clear({ ...target, fromTaxYear: year, toTaxYear: year }))}>
            Reset this year
          </Button>
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => run(() => repo.overrides.clear({ ...target, fromTaxYear: year, toTaxYear: null }))}>
            Reset from this year onwards
          </Button>
        </div>
      )}
      {ruleable && (
        <fieldset className="space-y-2 border-t border-black/5 pt-3">
          <legend className="font-medium text-[#1a1a18]">Change how it rises from this year</legend>
          <p className="text-xs text-[#8a8a84]">Shipped: {describeShippedUprating(settingKey)}.</p>
          <div className="flex gap-2">
            <div className="space-y-1 flex-1">
              <Label htmlFor={`${inputId}-method`}>Rises with</Label>
              <NativeSelect id={`${inputId}-method`} value={method} onChange={(e) => setMethod(e.target.value as UprateMethod)}>
                {UPRATE_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {UPRATE_METHOD_LABELS[m]}
                  </option>
                ))}
              </NativeSelect>
            </div>
            {method === 'fixed' && (
              <div className="space-y-1 w-28">
                <Label htmlFor={`${inputId}-rate`}>Rate (% a year)</Label>
                <Input id={`${inputId}-rate`} inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} />
              </div>
            )}
          </div>
          <p className="text-xs text-[#8a8a84]">
            Each year is last year’s figure uprated by this. {ruleRoundingText(settingKey)} A value set for a year at this level beats the rule, and later years rise from it.
          </p>
          {warning && <p className="text-xs text-amber-800">{warning}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" disabled={busy} onClick={setRule}>
              Apply from this year onwards
            </Button>
            {state.ownRule && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => run(() => repo.overrides.clear({ ...target, fromTaxYear: year, toTaxYear: null, rules: true }))}
              >
                Remove rule from this year onwards
              </Button>
            )}
          </div>
        </fieldset>
      )}
    </form>
  );
}

/** What "This year only" does to the following year: an override ends at its last year (FAT-147), unless a rule then rises from it. */
function thisYearOnlyText(unit: ConfigUnit, next: NextYear): string {
  if (!next) return 'later years go back to their usual figures.';
  if (next.byRule) return `${taxYearLabel(next.year)} onwards rise from this value by the uprating rule.`;
  return `from ${taxYearLabel(next.year)} it goes back to ${formatCell(next.value, unit)}.`;
}
