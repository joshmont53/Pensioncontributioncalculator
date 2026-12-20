import { useMemo, useState, type ReactNode } from 'react';
import {
  ANNUITY_LEVEL_KEYS, ANNUITY_RATE_AGES, ANNUITY_RATES_GROUP, ANNUITY_RISING_KEYS, CONFIG_REGISTRY, RISK_LEVELS_GROUP, describeShippedUprating, describeSource, describeYears, taxYearLabel,
  type AssumptionOverride, type ConfigKey, type ConfigSource, type OverrideLevel, type YearConfig,
} from '@calc/core/cashflow';
import { Button, cardClass, NativeSelect, SegmentedControl, TabList } from '../../kit';
import { toRepositoryError } from '../data/errors';
import { useRepository } from '../data/RepositoryProvider';
import {
  LEVEL_LABELS, SETTINGS_YEARS, afterText, formatCell, formatSetting, overrideValueText, inheritedOverrides, isOverriddenSource, isPublished, overridesAtLevel,
  resolveForLevel, rowsAtLevel, ruleText, settingsTabs, tabOfKey, type LevelContext, type SettingGroup, type SettingsTab,
} from '../settings';
import { FundingSettings, type OwnStrategy } from './FundingSettings';
import { OverrideDialog, type OverrideValues } from './OverrideDialog';
import { YearGrid } from './YearGrid';

interface Props {
  ctx: LevelContext;
  /** Every override that could apply (adviser defaults, and the case's rows). */
  overrides: AssumptionOverride[];
  /** First tax year shown (the case's first projected year, or this tax year). */
  firstYear: number;
  /** Shown in the override dialog, e.g. "Applies to every scenario in Model 2026". */
  levelText: string;
  reload: () => void;
  /** The Life expectancy tab's content; the tab is left out without it (adviser defaults). */
  lifeExpectancy?: ReactNode;
  /** Adviser defaults: loads the cases with their own shortfall funding strategy. */
  ownStrategies?: () => Promise<OwnStrategy[]>;
  /** In a case: switch Settings to another level (Shortfall funding's level buttons). */
  onLevel?: (level: OverrideLevel) => void;
  /** In a case: the open scenario's Draw order page. */
  drawOrderHref?: string;
}

/** Years in a tax table's columns (as in the mockup), from the year chosen. */
const TABLE_YEARS = 6;

type Editing = { key: ConfigKey; row?: AssumptionOverride; year?: number } | null;

/**
 * Settings and assumptions in a list on the left (FAT-155; a list since FAT-113): Economic, Income tax, National
 * Insurance, Other tax, Life expectancy, Shortfall funding and Overrides. Each setting's value at this level, where
 * it comes from, and this level's overrides; "Year by year" shows the section's settings in the year grid.
 */
export function SettingsPanel({ ctx, overrides, firstYear, levelText, reload, lifeExpectancy, ownStrategies, onLevel, drawOrderHref }: Props) {
  const repo = useRepository();
  const [tab, setTab] = useState<SettingsTab>('economic');
  const [mode, setMode] = useState<'simple' | 'grid'>('simple');
  const [year, setYear] = useState(firstYear);
  const [editing, setEditing] = useState<Editing>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const years = useMemo(() => Array.from({ length: SETTINGS_YEARS }, (_, i) => firstYear + i), [firstYear]);
  const tabs = useMemo(() => settingsTabs().filter((t) => t.id !== 'life' || lifeExpectancy), [lifeExpectancy]);
  const current = tabs.find((t) => t.id === tab) ?? tabs[0];

  const resolved = useMemo(() => resolveForLevel(ctx, overrides, firstYear), [overrides, firstYear, ctx]);
  const shownIndex = Math.max(0, resolved.years.findIndex((y) => y.year === year));
  const shown = resolved.years[shownIndex];
  const later = resolved.years.slice(shownIndex + 1);
  const own = overridesAtLevel(overrides, ctx);

  async function act(fn: () => Promise<unknown>) {
    setActionError(null);
    try {
      await fn();
      reload();
    } catch (e) {
      setActionError(toRepositoryError(e).message);
    }
  }

  async function save(v: OverrideValues) {
    if (!editing) return;
    if (editing.row) {
      // a value stays a value; a rule can change its method
      const { uprateBy, ...rest } = v;
      await repo.overrides.update(editing.row.id, uprateBy ? v : rest);
    }
    else {
      // replaces this level's existing value for those years (splitting as needed)
      await repo.overrides.set({
        scope: ctx.level,
        caseId: ctx.level === 'global' ? null : ctx.caseId,
        scenarioId: ctx.level === 'scenario' ? ctx.scenarioId : null,
        key: editing.key,
        ...v,
      });
    }
    reload();
  }

  const rowProps = (key: ConfigKey) => ({
    settingKey: key,
    level: ctx.level,
    rows: rowsAtLevel(overrides, ctx, key),
    onOverride: () => setEditing({ key }),
    onEdit: (r: AssumptionOverride) => setEditing({ key, row: r }),
    onRemove: (r: AssumptionOverride) => act(() => repo.overrides.delete(r.id)),
  });

  const editingYear = editing?.year ?? year;
  const editingValue = editing ? (resolved.years.find((y) => y.year === editingYear) ?? shown).values[editing.key] : null;
  const isSettings = current.groups.length > 0 && !current.ownLayout;

  const tableYears = resolved.years.slice(shownIndex, shownIndex + TABLE_YEARS);
  const next = resolved.years[shownIndex + TABLE_YEARS];
  const taxTable = (g: SettingGroup, inGroup = false) => (
    <TaxTable group={g} inGroup={inGroup} years={tableYears} next={next} level={ctx.level} rowProps={rowProps} onPick={(key, y) => setEditing({ key, year: y })} />
  );

  return (
    <div className="flex flex-wrap items-start gap-x-7 gap-y-4">
      <nav aria-label="Settings sections" className="w-full flex-none self-stretch border-line md:w-[220px] md:border-r md:pr-3.5">
        <p className="mb-1.5 px-2.5 text-[11px] font-semibold uppercase tracking-[.06em] text-ink-muted">Settings</p>
        <TabList
          label="Settings" value={current.id} onChange={setTab} orientation="vertical"
          tabs={tabs.map((t) => ({ id: t.id, label: t.id === 'overrides' ? `Overrides (${own.length})` : t.label }))}
        />
      </nav>

      <div className="min-w-0 flex-[999_1_560px] space-y-5">
      {resolved.ignored.length > 0 && (
        <div role="alert" className="rounded-xl border border-warn-line bg-warn-soft px-4 py-3 text-sm text-warn">
          <p className="font-medium mb-2">These overrides can’t be used, so they are ignored:</p>
          <ul className="space-y-1">
            {resolved.ignored.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center gap-3">
                <span>
                  <code>{i.key}</code>: {i.reason}
                </span>
                <Button variant="secondary" size="sm" onClick={() => act(() => repo.overrides.delete(i.id))} aria-label={`Remove ${i.key}`}>
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {isSettings && (
        <div className="flex flex-wrap items-center justify-end gap-3 text-sm">
          {mode === 'simple' && (
            <>
              <label htmlFor="settings-year" className="text-ink-muted">
                Show values for
              </label>
              <NativeSelect id="settings-year" className="w-32" value={year} onChange={(e) => setYear(Number(e.target.value))}>
                {years.map((y) => (
                  <option key={y} value={y}>
                    {taxYearLabel(y)}
                  </option>
                ))}
              </NativeSelect>
            </>
          )}
          <SegmentedControl label="View" value={mode} onChange={setMode} options={[{ value: 'simple', label: 'One year' }, { value: 'grid', label: 'Year by year' }]} />
        </div>
      )}
      {actionError && <p role="alert" className="text-sm text-danger">{actionError}</p>}

      <div role="tabpanel" aria-label={current.label}>
        {isSettings && mode === 'grid' && (
          <YearGrid key={current.id} ctx={ctx} overrides={overrides} firstYear={firstYear} reload={reload} groupNames={current.groups.map((g) => g.name)} />
        )}

        {isSettings && mode === 'simple' && current.id === 'economic' && current.groups.map((g) => g.name === ANNUITY_RATES_GROUP ? (
          <AnnuityRates key={g.name} shown={shown} rowProps={rowProps} />
        ) : (
          <section key={g.name} aria-label={g.name} className={`${cardClass} overflow-hidden mt-4 first:mt-0`}>
            {g.name === RISK_LEVELS_GROUP && (
              <div className="border-b border-line px-6 py-4">
                <h3 className="text-[15px] font-semibold text-ink">Risk levels</h3>
                <p className="mt-1 text-sm text-ink-muted">
                  Each investment and pension has a risk level. Unless it has its own rate, it grows at its level’s rate. These figures are settings, with per-year overrides like every rate.
                </p>
              </div>
            )}
            <div className="hidden grid-cols-[minmax(0,1fr)_7rem_minmax(0,16rem)_6rem] gap-4 border-b border-line bg-surface-muted px-6 py-2.5 text-xs font-medium text-ink-muted md:grid">
              <span>{g.name === RISK_LEVELS_GROUP ? 'Level' : 'Assumption'}</span><span className="text-right">{g.name === RISK_LEVELS_GROUP ? `Return ${taxYearLabel(shown.year)}` : taxYearLabel(shown.year)}</span><span>Where it comes from</span><span />
            </div>
            <div className="divide-y divide-line-soft">
              {g.keys.map((key) => <SettingRow key={key} {...rowProps(key)} shown={shown} later={later} />)}
            </div>
          </section>
        ))}

        {isSettings && mode === 'simple' && current.id !== 'economic' && (
          <div className="space-y-4">
            {current.groups.length === 1
              ? taxTable(current.groups[0])
              : current.groups.map((g) => (
                <details key={g.name} className={`${cardClass} overflow-hidden`}>
                  <summary className="cursor-pointer px-6 py-4 text-base font-semibold text-ink">
                    {g.name}
                    <OverrideCount n={g.keys.reduce((t, k) => t + rowsAtLevel(overrides, ctx, k).length, 0)} />
                  </summary>
                  <div className="border-t border-line">{taxTable(g, true)}</div>
                </details>
              ))}
            <p className="text-sm text-ink-muted">
              Published figures in black; projected figures in grey follow the rule under “After that”. Click a figure to change it from that year.
            </p>
          </div>
        )}

        {current.id === 'life' && lifeExpectancy}

        {current.id === 'funding' && (
          <FundingSettings
            ctx={ctx} overrides={overrides} firstYear={firstYear} resolved={resolved} reload={reload}
            ownStrategies={ownStrategies} onLevel={onLevel} drawOrderHref={drawOrderHref}
          />
        )}

        {current.id === 'overrides' && (
          <OverridesList
            own={own}
            inherited={inheritedOverrides(overrides, ctx)}
            level={ctx.level}
            onEdit={(r) => setEditing({ key: r.key as ConfigKey, row: r })}
            onRemove={(r) => act(() => repo.overrides.delete(r.id))}
            onOpenTab={(r) => setTab(tabOfKey(r.key as ConfigKey).id)}
          />
        )}
      </div>
      </div>

      <OverrideDialog
        open={editing !== null}
        onOpenChange={(o) => !o && setEditing(null)}
        def={editing ? CONFIG_REGISTRY[editing.key] : null}
        existing={editing?.row}
        levelText={levelText}
        current={typeof editingValue === 'boolean' ? Number(editingValue) : (editingValue ?? undefined)}
        year={editingYear}
        initialApplies={editing?.year != null ? 'from' : 'all'}
        years={years}
        onSave={save}
      />
    </div>
  );
}

type RowProps = {
  settingKey: ConfigKey;
  level: OverrideLevel;
  rows: AssumptionOverride[];
  onOverride: () => void;
  onEdit: (r: AssumptionOverride) => void;
  onRemove: (r: AssumptionOverride) => void;
};

const OWN_CELL = 'bg-warn-line font-semibold text-ink';
const INHERITED_CELL = 'bg-warn-soft text-ink';

/** A tax group as in the mockup: a row per figure, a column per year, then what happens after. */
function TaxTable({ group, inGroup, years, next, level, rowProps, onPick }: {
  group: SettingGroup; inGroup: boolean; years: YearConfig[]; next: YearConfig | undefined; level: OverrideLevel;
  rowProps: (key: ConfigKey) => RowProps; onPick: (key: ConfigKey, year: number) => void;
}) {
  return (
    // inside a collapsible group it needs no card of its own
    <div className={`${inGroup ? '' : cardClass} overflow-x-auto`}>
      <table aria-label={group.name} className="w-full min-w-[56rem] border-collapse text-sm tabular-nums">
        <thead>
          <tr className="bg-surface-muted text-xs text-ink-muted">
            <th scope="col" className="px-4 py-2.5 text-left font-medium">{inGroup ? 'Figure' : group.name}</th>
            {years.map((y) => <th key={y.year} scope="col" className="px-2 py-2.5 text-right font-medium whitespace-nowrap">{taxYearLabel(y.year)}</th>)}
            <th scope="col" className="px-4 py-2.5 text-left font-medium">After that</th>
          </tr>
        </thead>
        <tbody>
          {group.keys.map((key) => {
            const def = CONFIG_REGISTRY[key];
            return (
              <tr key={key} className="border-t border-line-soft align-top">
                <td className="px-4 py-2.5">
                  <TaxRowHead {...rowProps(key)} shown={years[0]} later={years.slice(1)} />
                </td>
                {years.map((y) => {
                  const src = y.sources[key];
                  const overridden = isOverriddenSource(src.kind);
                  const mine = overridden && (src as { level: OverrideLevel }).level === level;
                  const text = formatCell(y.values[key], def.unit);
                  return (
                    <td key={y.year} className="px-1 py-1.5 text-right">
                      <button
                        type="button"
                        aria-label={`${def.label}, ${taxYearLabel(y.year)}: ${text}`}
                        title={describeSource(src)}
                        onClick={() => onPick(key, y.year)}
                        className={`min-h-8 w-full rounded-md px-2 text-right whitespace-nowrap [font:inherit] hover:ring-1 hover:ring-line ${
                          mine ? OWN_CELL : overridden ? INHERITED_CELL : isPublished(y, key) ? 'text-ink' : 'text-ink-muted'
                        }`}
                      >
                        {text}
                      </button>
                    </td>
                  );
                })}
                <td className="px-4 py-2.5 text-ink-muted">{afterText(next, key)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** A tax figure's name, where its first shown year comes from, and this level's overrides. role=group names it for screen readers and tests. */
function TaxRowHead({ settingKey, shown, later, level, rows, onOverride, onEdit, onRemove }: RowProps & { shown: YearConfig; later: YearConfig[] }) {
  const def = CONFIG_REGISTRY[settingKey];
  const src = shown.sources[settingKey];
  const ownSrc = isOverriddenSource(src.kind) && (src as { level: OverrideLevel }).level === level;
  const shipped = def.kind === 'tax' && (def.unit === 'gbp' || def.unit === 'gbpWeekly') ? describeShippedUprating(settingKey) : null;
  const varies = later.some((y) => y.values[settingKey] !== shown.values[settingKey]);
  return (
    <div role="group" aria-label={def.label} className="w-[22rem] max-w-[22rem] space-y-0.5">
      <p className="flex items-baseline justify-between gap-3">
        <span className="font-medium text-ink">{def.label}</span>
        <Button variant="link" size="sm" className="h-auto flex-none text-xs" onClick={onOverride} aria-label={`Override ${def.label}`}>
          Override
        </Button>
      </p>
      <p title={sourceText(src, level)} className={`truncate text-xs ${ownSrc ? 'text-ink' : 'text-ink-muted'}`}>{sourceText(src, level)}</p>
      {shipped && <p className="truncate text-xs text-ink-muted">Shipped: {shipped}</p>}
      {varies && <p className="sr-only">Changes in later years</p>}
      <OwnRows def={def} rows={rows} onEdit={onEdit} onRemove={onRemove} />
    </div>
  );
}

function OwnRows({ def, rows, onEdit, onRemove }: { def: (typeof CONFIG_REGISTRY)[ConfigKey]; rows: AssumptionOverride[]; onEdit: (r: AssumptionOverride) => void; onRemove: (r: AssumptionOverride) => void }) {
  if (rows.length === 0) return null;
  return (
    <ul className="pt-1 space-y-1">
      {rows.map((r) => {
        const years = describeYears(r.fromTaxYear, r.toTaxYear);
        const yearsText = years.charAt(0).toUpperCase() + years.slice(1);
        const what = r.uprateBy ? ruleText(r.uprateBy, r.value) : overrideValueText(def, r.value);
        const noun = r.uprateBy ? 'rule' : 'override';
        return (
          <li key={r.id} className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-ink">{`${yearsText}: ${what}${r.note ? ` · ${r.note}` : ''}`}</span>
            <Button variant="secondary" size="sm" className="h-7" onClick={() => onEdit(r)} aria-label={`Edit ${noun}: ${years}`}>
              Edit
            </Button>
            <Button variant="secondary" size="sm" className="h-7" onClick={() => onRemove(r)} aria-label={`Remove ${noun}: ${years}`}>
              Remove
            </Button>
          </li>
        );
      })}
    </ul>
  );
}

/** Every override and rule at this level, with what it inherits from the levels below. */
function OverridesList({ own, inherited, level, onEdit, onRemove, onOpenTab }: {
  own: AssumptionOverride[]; inherited: AssumptionOverride[]; level: OverrideLevel;
  onEdit: (r: AssumptionOverride) => void; onRemove: (r: AssumptionOverride) => void; onOpenTab: (r: AssumptionOverride) => void;
}) {
  const line = (r: AssumptionOverride) => {
    const def = CONFIG_REGISTRY[r.key as ConfigKey];
    const years = describeYears(r.fromTaxYear, r.toTaxYear);
    return {
      def, years,
      what: r.uprateBy ? ruleText(r.uprateBy, r.value) : overrideValueText(def, r.value),
    };
  };
  const known = (r: AssumptionOverride) => r.key in CONFIG_REGISTRY; // unknown keys are listed in the alert above
  return (
    <div className="space-y-6">
      <section aria-label={`Set at this level (${LEVEL_LABELS[level]})`} className={`${cardClass} overflow-hidden`}>
        <h2 className="border-b border-line px-6 py-3 text-base font-semibold text-ink">Set here</h2>
        {own.filter(known).length === 0 ? (
          <p className="px-6 py-4 text-sm text-ink-muted">Nothing is overridden at this level. Every figure comes from the levels below or the shipped settings.</p>
        ) : (
          <ul className="divide-y divide-line-soft">
            {own.filter(known).map((r) => {
              const { def, years, what } = line(r);
              const noun = r.uprateBy ? 'rule' : 'override';
              return (
                <li key={r.id} aria-label={def.label} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-6 py-3 text-sm">
                  <div className="min-w-0 flex-1">
                    <button type="button" className="font-medium text-ink underline-offset-4 hover:underline" onClick={() => onOpenTab(r)}>{def.label}</button>
                    <p className="text-ink-muted">{`${years.charAt(0).toUpperCase() + years.slice(1)}: ${what}${r.note ? ` · ${r.note}` : ''}`}</p>
                  </div>
                  <span className="text-xs text-ink-muted">{tabOfKey(r.key as ConfigKey).label}</span>
                  <Button variant="secondary" size="sm" className="h-7" onClick={() => onEdit(r)} aria-label={`Edit ${def.label} ${noun}: ${years}`}>Edit</Button>
                  <Button variant="secondary" size="sm" className="h-7" onClick={() => onRemove(r)} aria-label={`Remove ${def.label} ${noun}: ${years}`}>Remove</Button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      {level !== 'global' && (
        <section aria-label="Inherited" className={`${cardClass} overflow-hidden`}>
          <h2 className="border-b border-line px-6 py-3 text-base font-semibold text-ink">Inherited from {level === 'scenario' ? 'the case and your defaults' : 'your defaults'}</h2>
          {inherited.filter(known).length === 0 ? (
            <p className="px-6 py-4 text-sm text-ink-muted">Nothing.</p>
          ) : (
            <ul className="divide-y divide-line-soft">
              {inherited.filter(known).map((r) => {
                const { def, years, what } = line(r);
                return (
                  <li key={r.id} aria-label={def.label} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-6 py-3 text-sm">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-ink">{def.label}</p>
                      <p className="text-ink-muted">{`${years.charAt(0).toUpperCase() + years.slice(1)}: ${what}${r.note ? ` · ${r.note}` : ''}`}</p>
                    </div>
                    <span className="text-xs text-ink-muted">{LEVEL_LABELS[r.scope as OverrideLevel]}</span>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="border-t border-line px-6 py-3 text-xs text-ink-muted">An override set here beats these for the years it covers.</p>
        </section>
      )}
    </div>
  );
}

function OverrideCount({ n }: { n: number }) {
  if (!n) return null;
  return <span className="ml-2 text-sm font-normal text-ink-muted">({n} override{n === 1 ? '' : 's'} here)</span>;
}

function sourceText(source: ConfigSource, level: OverrideLevel) {
  const text = describeSource(source);
  return isOverriddenSource(source.kind) && (source as { level: OverrideLevel }).level !== level ? `Inherited: ${text}` : text;
}

function SettingRow({ settingKey, shown, later, level, rows, onOverride, onEdit, onRemove }: RowProps & { shown: YearConfig; later: YearConfig[] }) {
  const def = CONFIG_REGISTRY[settingKey];
  const value = shown.values[settingKey];
  const varies = later.some((y) => y.values[settingKey] !== value);
  const src = shown.sources[settingKey];
  const own = isOverriddenSource(src.kind) && (src as { level: OverrideLevel }).level === level;
  const overridden = isOverriddenSource(src.kind);
  const shipped = def.kind === 'tax' && (def.unit === 'gbp' || def.unit === 'gbpWeekly') ? describeShippedUprating(settingKey) : null;

  return (
    <div role="group" aria-label={def.label} className="grid gap-x-4 gap-y-1 px-6 py-3 text-sm md:grid-cols-[minmax(0,1fr)_7rem_minmax(0,16rem)_6rem] md:items-start">
      <div className="min-w-0 space-y-0.5">
        <p className="font-medium text-ink">{def.label}</p>
        {def.description && <p className="text-xs text-ink-muted">{def.description}</p>}
        {shipped && <p className="text-xs text-ink-muted">Shipped: {shipped}</p>}
        {varies && <p className="text-xs text-warn">Changes in later years</p>}
        <OwnRows def={def} rows={rows} onEdit={onEdit} onRemove={onRemove} />
      </div>
      <span className={`tabular-nums text-base md:text-right ${own ? 'font-semibold text-ink' : 'font-semibold text-ink'}`}>{formatSetting(value, def.unit)}</span>
      <p className="min-w-0">
        <span className={`inline-block rounded-md px-2 py-0.5 text-xs ${overridden ? 'bg-warn-soft text-warn' : 'bg-surface-sunken text-ink-3'}`}>
          {sourceText(src, level)}
        </span>
      </p>
      <div className="md:text-right">
        <Button variant="secondary" size="sm" onClick={onOverride} aria-label={`Override ${def.label}`}>
          Override
        </Button>
      </div>
    </div>
  );
}

/**
 * The annuity rates (FAT-200), as on the board: a table by age when bought, level and rising with RPI or CPI. Each
 * rate opens the usual override, so a case or a range of years can change it.
 */
function AnnuityRates({ shown, rowProps }: { shown: YearConfig; rowProps: (key: ConfigKey) => RowProps }) {
  const cell = (key: ConfigKey) => {
    const p = rowProps(key);
    const def = CONFIG_REGISTRY[key];
    const src = shown.sources[key];
    const overridden = isOverriddenSource(src.kind);
    return (
      <td className="px-3 py-1.5">
        <button
          type="button" onClick={p.onOverride} aria-label={`Override ${def.label}`}
          className="inline-flex h-[34px] w-full max-w-[140px] items-center justify-between rounded-lg border border-line-strong bg-surface px-2.5 text-sm tabular-nums text-ink hover:border-brand"
        >
          {formatSetting(shown.values[key], def.unit)}
          {overridden && <span className="ml-2 rounded bg-warn-soft px-1.5 text-[11px] text-warn">{sourceText(src, p.level)}</span>}
        </button>
      </td>
    );
  };
  const keys = [...ANNUITY_LEVEL_KEYS, ...ANNUITY_RISING_KEYS];
  return (
    <section aria-label="Annuity rates" className={`${cardClass} mt-4 px-6 py-4`}>
      <h3 className="text-[15px] font-semibold text-ink">Annuity rates</h3>
      <p className="mt-1 max-w-[760px] text-sm text-ink-muted">
        A year’s annuity as a % of the purchase price: single life, no guarantee, paid monthly in advance. Used when a pension’s Annuitise decision leaves its rate blank. Between two ages, the rate is read along the line between them (72: two-fifths of the way from 70 to 75).
      </p>
      <table className="mt-3 w-full max-w-[620px] border-collapse text-sm">
        <thead>
          <tr className="border-b border-line text-left text-xs font-medium text-ink-muted">
            <th scope="col" className="py-1.5 pr-3 font-medium">Age when bought</th>
            <th scope="col" className="px-3 py-1.5 font-medium">Level</th>
            <th scope="col" className="px-3 py-1.5 font-medium">Rising with RPI or CPI</th>
          </tr>
        </thead>
        <tbody>
          {ANNUITY_RATE_AGES.map((age, i) => (
            <tr key={age} className="border-b border-line-soft">
              <th scope="row" className="py-1.5 pr-3 text-left font-medium tabular-nums text-ink">{age}</th>
              {cell(ANNUITY_LEVEL_KEYS[i])}
              {cell(ANNUITY_RISING_KEYS[i])}
            </tr>
          ))}
        </tbody>
      </table>
      {keys.map((key) => {
        const p = rowProps(key);
        return p.rows.length > 0 && <OwnRows key={key} def={CONFIG_REGISTRY[key]} rows={p.rows} onEdit={p.onEdit} onRemove={p.onRemove} />;
      })}
      <p className="mt-3 rounded-lg bg-surface-muted px-3 py-2 text-sm text-ink-2">
        Under 55 the 55 rate is used; over 85, the 85 rate. A fixed increase, a guarantee or joint life changes the rate a lot: for those, the decision asks for the quoted rate.
      </p>
      <p className="mt-2.5 text-xs text-ink-muted">Each rate is a setting like any other: a case can change it, and Overrides can change it for a range of years.</p>
    </section>
  );
}
