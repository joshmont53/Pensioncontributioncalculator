import { useMemo, useState } from 'react';
import {
  CONFIG_REGISTRY, describeShippedUprating, describeSource, describeYears, taxYearLabel,
  type AssumptionOverride, type ConfigKey, type ConfigSource, type OverrideLevel, type YearConfig,
} from '@calc/core/cashflow';
import { Button, cardClass, NativeSelect, SegmentedControl } from '../../kit';
import { toRepositoryError } from '../data/errors';
import { useRepository } from '../data/RepositoryProvider';
import {
  SETTINGS_YEARS, formatSetting, isOverriddenSource, resolveForLevel, rowsAtLevel, ruleText, settingGroups, type LevelContext,
} from '../settings';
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
}

type Editing = { key: ConfigKey; row?: AssumptionOverride } | null;

/** Every setting's value at a level for a chosen year, where it comes from, and this level's overrides. */
export function SettingsPanel({ ctx, overrides, firstYear, levelText, reload }: Props) {
  const repo = useRepository();
  const [mode, setMode] = useState<'simple' | 'grid'>('simple');
  const [year, setYear] = useState(firstYear);
  const [editing, setEditing] = useState<Editing>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const years = useMemo(() => Array.from({ length: SETTINGS_YEARS }, (_, i) => firstYear + i), [firstYear]);
  const groups = useMemo(() => settingGroups(), []);

  const resolved = useMemo(() => resolveForLevel(ctx, overrides, firstYear), [overrides, firstYear, ctx]);
  const shown = resolved.years.find((y) => y.year === year) ?? resolved.years[0];
  const later = resolved.years.filter((y) => y.year > shown.year);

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

  const row = (key: ConfigKey) => (
    <SettingRow
      key={key}
      settingKey={key}
      shown={shown}
      later={later}
      level={ctx.level}
      rows={rowsAtLevel(overrides, ctx, key)}
      onOverride={() => setEditing({ key })}
      onEdit={(r) => setEditing({ key, row: r })}
      onRemove={(r) => act(() => repo.overrides.delete(r.id))}
    />
  );

  const editingValue = editing ? shown.values[editing.key] : null;

  const modeSwitch = (
    <SegmentedControl label="View" value={mode} onChange={setMode} options={[{ value: 'simple', label: 'Simple' }, { value: 'grid', label: 'Year by year' }]} />
  );

  if (mode === 'grid') {
    return (
      <div className="space-y-6">
        {modeSwitch}
        <YearGrid ctx={ctx} overrides={overrides} firstYear={firstYear} reload={reload} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {modeSwitch}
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

      <div className="flex flex-wrap items-center gap-3 text-sm">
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
        {actionError && <p className="text-danger">{actionError}</p>}
      </div>

      {groups.map((g) =>
        g.kind === 'economic' ? (
          <section key={g.name} aria-labelledby="settings-economic" className={`${cardClass} overflow-hidden`}>
            <h2 id="settings-economic" className="px-6 pt-5 pb-3 text-base font-semibold text-ink">
              {g.name}
            </h2>
            <div className="divide-y divide-line-soft">{g.keys.map(row)}</div>
          </section>
        ) : (
          <details key={g.name} className={`${cardClass} overflow-hidden`}>
            <summary className="cursor-pointer px-6 py-4 text-base font-semibold text-ink">
              {g.name}
              <OverrideCount n={g.keys.reduce((t, k) => t + rowsAtLevel(overrides, ctx, k).length, 0)} />
            </summary>
            <div className="divide-y divide-line-soft border-t border-black/5">{g.keys.map(row)}</div>
          </details>
        ),
      )}

      <OverrideDialog
        open={editing !== null}
        onOpenChange={(o) => !o && setEditing(null)}
        def={editing ? CONFIG_REGISTRY[editing.key] : null}
        existing={editing?.row}
        levelText={levelText}
        current={typeof editingValue === 'boolean' ? Number(editingValue) : (editingValue ?? undefined)}
        year={year}
        years={years}
        onSave={save}
      />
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

function SettingRow({
  settingKey, shown, later, level, rows, onOverride, onEdit, onRemove,
}: {
  settingKey: ConfigKey;
  shown: YearConfig;
  later: YearConfig[];
  level: OverrideLevel;
  rows: AssumptionOverride[];
  onOverride: () => void;
  onEdit: (r: AssumptionOverride) => void;
  onRemove: (r: AssumptionOverride) => void;
}) {
  const def = CONFIG_REGISTRY[settingKey];
  const value = shown.values[settingKey];
  const varies = later.some((y) => y.values[settingKey] !== value);
  const src = shown.sources[settingKey];
  const own = isOverriddenSource(src.kind) && (src as { level: OverrideLevel }).level === level;
  const shipped = def.kind === 'tax' && (def.unit === 'gbp' || def.unit === 'gbpWeekly') ? describeShippedUprating(settingKey) : null;

  return (
    <div role="group" aria-label={def.label} className="flex flex-wrap items-start justify-between gap-4 px-6 py-3 text-sm">
      <div className="space-y-0.5 min-w-0 flex-1">
        <p className="font-medium text-ink">{def.label}</p>
        {def.description && <p className="text-xs text-ink-muted">{def.description}</p>}
        <p className={own ? 'text-ink' : 'text-ink-muted'}>{sourceText(shown.sources[settingKey], level)}</p>
        {shipped && <p className="text-xs text-ink-muted">Shipped: {shipped}</p>}
        {varies && <p className="text-xs text-warn">Changes in later years</p>}
        {rows.length > 0 && (
          <ul className="pt-1 space-y-1">
            {rows.map((r) => {
              const years = describeYears(r.fromTaxYear, r.toTaxYear);
              const yearsText = years.charAt(0).toUpperCase() + years.slice(1);
              const what = r.uprateBy ? ruleText(r.uprateBy, r.value) : formatSetting(def.unit === 'flag' ? r.value === 1 : r.value, def.unit);
              const noun = r.uprateBy ? 'rule' : 'override';
              return (
                <li key={r.id} className="flex flex-wrap items-center gap-2">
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
        )}
      </div>
      <div className="flex items-center gap-3">
        <span className={`tabular-nums text-base ${own ? 'font-semibold text-ink' : 'text-ink'}`}>{formatSetting(value, def.unit)}</span>
        <Button variant="secondary" size="sm" onClick={onOverride} aria-label={`Override ${def.label}`}>
          Override
        </Button>
      </div>
    </div>
  );
}
