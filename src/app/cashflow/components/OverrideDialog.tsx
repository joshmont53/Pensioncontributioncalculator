import { useEffect, useState, type FormEvent } from 'react';
import {
  UPRATE_METHODS, UPRATE_METHOD_LABELS, canHaveUpratingRule, describeShippedUprating, describeYears, taxYearLabel,
  type AssumptionOverride, type ConfigKeyDef, type UprateMethod,
} from '@calc/core/cashflow';
import { Button, Field, Input, NativeSelect, Textarea, FormDialog } from '../../kit';
import { toRepositoryError } from '../data/errors';
import {
  VALUE_LABELS, allowedText, appliesOf, parseInput, parseRuleRate, publishedWarning, ruleRoundingText, toInput, yearsFor, type Applies,
} from '../settings';

export interface OverrideValues {
  value: number;
  fromTaxYear: number | null;
  toTaxYear: number | null;
  note: string | null;
  /** Set for an uprating rule (FAT-145); the value is then a fixed rule's rate, else 0. */
  uprateBy: UprateMethod | null;
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  def: ConfigKeyDef | null;
  /** The override being edited; omit to add one. */
  existing?: AssumptionOverride;
  /** Who it applies to, e.g. "This case: applies to every scenario in Model 2026". */
  levelText: string;
  /** Pre-filled value for a new override (the current one). */
  current?: number;
  /** Year shown in the panel; the default for "from" and "only". */
  year: number;
  /** For a new override: what "Applies to" starts at (default all years; a clicked figure starts at "from"). */
  initialApplies?: Applies;
  years: number[];
  /** Saves; throw to show the error and keep the dialog open. */
  onSave: (values: OverrideValues) => Promise<void>;
}

/** Add or change one override: a value or (£ figures) an uprating rule, which years, and a note. */
export function OverrideDialog({ open, onOpenChange, def, existing, levelText, current, year, initialApplies = 'all', years, onSave }: Props) {
  const [value, setValue] = useState('');
  const [kind, setKind] = useState<'value' | 'rule'>('value');
  const [method, setMethod] = useState<UprateMethod>('cpi');
  const [applies, setApplies] = useState<Applies>('all');
  const [taxYear, setTaxYear] = useState(year);
  const [note, setNote] = useState('');
  const [valueError, setValueError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !def) return;
    const rule = existing?.uprateBy ?? null;
    setKind(rule ? 'rule' : 'value');
    setMethod(rule ?? 'cpi');
    const start = existing ? existing.value : current;
    setValue(rule ? (rule === 'fixed' ? toInput('rate', existing!.value) : '') : start == null ? '' : toInput(def.unit, start));
    setApplies(existing ? appliesOf(existing) : initialApplies);
    setTaxYear(existing?.fromTaxYear ?? year);
    setNote(existing?.note ?? '');
    setValueError(null);
    setError(null);
  }, [open, def, existing, current, year, initialApplies]);

  if (!def) return null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    const isRule = kind === 'rule';
    const parsed = !isRule ? parseInput(def!, value) : method === 'fixed' ? parseRuleRate(def!.key, value) : { value: 0 };
    if ('error' in parsed) {
      setValueError(parsed.error);
      return;
    }
    setValueError(null);
    setError(null);
    setSaving(true);
    try {
      await onSave({ value: parsed.value, ...yearsFor(applies, taxYear, existing), note: note.trim() || null, uprateBy: isRule ? method : null });
      onOpenChange(false);
    } catch (err) {
      setError(toRepositoryError(err).message);
    } finally {
      setSaving(false);
    }
  }

  const yearOptions = years.includes(taxYear) ? years : [taxYear, ...years].sort((a, b) => a - b);
  const ruleable = canHaveUpratingRule(def.key);
  const isRule = kind === 'rule';
  const span = yearsFor(applies, taxYear, existing);
  const warning = isRule ? publishedWarning(def.key, span.fromTaxYear, span.toTaxYear) : null;

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={<>{existing ? `Change ${existing.uprateBy ? 'rule' : 'override'}: ${def.label}` : `Override ${def.label}`}</>}
      description={levelText}
      onSubmit={submit}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" disabled={saving}>
            Save override
          </Button>
        </>
      }
    >
      {ruleable && (
        <Field id="override-kind" label="What to change">
          <NativeSelect
            id="override-kind"
            value={kind}
            disabled={!!existing}
            onChange={(e) => {
              setKind(e.target.value as 'value' | 'rule');
              setValue('');
              setValueError(null);
            }}
          >
            <option value="value">Set a value</option>
            <option value="rule">Change how it rises</option>
          </NativeSelect>
        </Field>
      )}

      {isRule && (
        <Field id="override-method" label="Rises with" hint={`Shipped: ${describeShippedUprating(def.key)}. ${ruleRoundingText(def.key)}`}>
          <NativeSelect id="override-method" value={method} onChange={(e) => setMethod(e.target.value as UprateMethod)}>
            {UPRATE_METHODS.map((m) => (
              <option key={m} value={m}>
                {UPRATE_METHOD_LABELS[m]}
              </option>
            ))}
          </NativeSelect>
        </Field>
      )}

      {(!isRule || method === 'fixed') && (
        <Field
          id="override-value"
          label={isRule ? 'Rate (% a year)' : VALUE_LABELS[def.unit]}
          error={valueError ?? undefined}
          hint={isRule ? 'Allowed: -20% to 20% a year' : allowedText(def)}
        >
          {def.unit === 'choice' && def.options ? (
            <NativeSelect id="override-value" value={value} onChange={(e) => setValue(e.target.value)} aria-invalid={valueError ? true : undefined}>
              <option value="">Choose…</option>
              {def.options.map((o, i) => <option key={o} value={String(i)}>{o}</option>)}
            </NativeSelect>
          ) : def.unit === 'flag' ? (
            <NativeSelect id="override-value" value={value} onChange={(e) => setValue(e.target.value)} aria-invalid={valueError ? true : undefined}>
              <option value="">Choose…</option>
              <option value="yes">Yes</option>
              <option value="no">No</option>
            </NativeSelect>
          ) : (
            <Input
              id="override-value"
              inputMode="decimal"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              aria-invalid={valueError ? true : undefined}
              aria-describedby={valueError ? 'override-value-error' : undefined}
            />
          )}
        </Field>
      )}

      <Field id="override-applies" label="Applies to">
        <NativeSelect id="override-applies" value={applies} onChange={(e) => setApplies(e.target.value as Applies)}>
          <option value="all">All years</option>
          <option value="from">From a tax year onwards</option>
          <option value="only">One tax year only</option>
          {existing && appliesOf(existing) === 'range' && (
            <option value="range">{`${describeYears(existing.fromTaxYear, existing.toTaxYear)} (set in the year-by-year view)`}</option>
          )}
        </NativeSelect>
      </Field>

      {(applies === 'from' || applies === 'only') && (
        <Field id="override-year" label={applies === 'from' ? 'From tax year' : 'Tax year'}>
          <NativeSelect id="override-year" value={taxYear} onChange={(e) => setTaxYear(Number(e.target.value))}>
            {yearOptions.map((y) => (
              <option key={y} value={y}>
                {taxYearLabel(y)}
              </option>
            ))}
          </NativeSelect>
        </Field>
      )}

      <Field id="override-note" label="Note (optional)">
        <Textarea id="override-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Autumn Budget announcement" />
      </Field>

      {isRule && (
        <p className="text-xs text-ink-muted">
          Each year is last year’s figure uprated by this rule. A value set for a year at this level beats the rule, and later years rise from it.
        </p>
      )}
      {warning && <p className="text-xs text-warn">{warning}</p>}
      {!existing && (
        <p className="text-xs text-ink-muted">
          {isRule ? 'Replaces any rule already set at this level for those years.' : 'Replaces any override already set at this level for those years.'}
        </p>
      )}

      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </FormDialog>
  );
}
