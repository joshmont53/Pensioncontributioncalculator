import { useState, type FormEvent } from 'react';
import {
  PLAN_INCREASE_TYPES, ScenarioEventSaveSchema, eventParams, isVentureWrapper, taxYearLabel,
  type Investment, type Person, type PlanIncreaseType, type ScenarioEvent, type ScenarioEventSave, type VentureScheme,
} from '@calc/core/cashflow';
import { ChoiceField, Field, Label, NativeSelect, PanelSection, Switch } from '../../kit';
import { invalid } from '../formHelpers';
import { incomeYearChoices, parseMoney, parsePercent, percentInput } from '../incomes';
import { copyChanges, type CopyChanges, type CopyGroup } from '../subscriptionCopies';
import { PanelInput } from './panelFields';

const SCHEMES: { value: VentureScheme; label: string }[] = [{ value: 'vct', label: 'VCT' }, { value: 'eis', label: 'EIS' }, { value: 'seis', label: 'SEIS' }];
const INCREASES: { value: PlanIncreaseType; label: string }[] = PLAN_INCREASE_TYPES.map((t) => ({ value: t, label: { none: 'None', cpi: 'CPI', fixed: 'Fixed rate' }[t] }));

type Key = 'investmentId' | 'triggerValue' | 'amount' | 'endTaxYear' | 'increase' | 'increaseRate' | 'carryBack' | 'scenarios';
const yearOf = (v: string) => (v === '' ? null : Number(v));
const yearValue = (y: number | null | undefined) => (y == null ? '' : String(y));

/**
 * A VCT, EIS or SEIS subscription (FAT-98; on Contributions from FAT-187), as the FactContributions board: the holding,
 * the amount a year, the years, and which scenarios it's in. Saving writes one copy into each scenario ticked.
 */
export function SubscriptionPanelForm({ formId, label, caseId, caseStartTaxYear, clients, people, holdings, initialHoldingId, scenarios, openScenarioId, group, events, onApply, onDone }: {
  formId: string;
  label: string;
  caseId: string;
  caseStartTaxYear: number;
  clients: Person[];
  people: Person[];
  /** The household's VCT, EIS and SEIS holdings that every scenario sees. */
  holdings: Investment[];
  /** A new subscription's holding, e.g. from "Add on Contributions" on the holding's record (FAT-188). */
  initialHoldingId?: string | null;
  /** The case's scenarios, one switch each. */
  scenarios: { id: string; name: string }[];
  /** Ticked when adding. */
  openScenarioId: string;
  /** The copies being edited, or null to add. */
  group: CopyGroup | null;
  /** The case's scenario events, so a scenario never gets the same subscription twice. */
  events: ScenarioEvent[];
  /** Saves and deletes the copies. */
  onApply: (changes: Extract<CopyChanges, { ok: true }>) => Promise<void>;
  onDone: () => void;
}) {
  const first = group?.events[0] ?? null;
  const current = first ? eventParams(first) : null;
  const p = (current?.ok && current.eventType === 'investment_subscription' ? current.params : {}) as Record<string, unknown>;
  const holding0 = holdings.find((h) => h.id === (first ? first.investmentId : initialHoldingId)) ?? null;
  const ownerOf = (h: Investment | null) => h?.owners[0]?.personId ?? null;
  const whose = (first ? people.filter((x) => x.id === ownerOf(holding0)) : clients).map((x) => ({ value: x.id, label: x.firstName }));
  const [personId, setPersonId] = useState<string | null>(ownerOf(holding0) ?? (whose.length === 1 ? whose[0].value : null));
  const holdingsOf = (id: string | null, s: VentureScheme | null) => holdings.filter((h) => h.wrapper === s && ownerOf(h) === id);
  const firstScheme = (id: string | null) => SCHEMES.find((s) => holdingsOf(id, s.value).length > 0)?.value ?? 'vct';
  const [scheme, setScheme] = useState<VentureScheme>(holding0 && isVentureWrapper(holding0.wrapper) ? holding0.wrapper : firstScheme(personId));
  const [holdingId, setHoldingId] = useState(holding0?.id ?? holdingsOf(personId, scheme)[0]?.id ?? '');
  const [firstYear, setFirstYear] = useState(yearValue(first?.triggerValue ?? caseStartTaxYear));
  const [amount, setAmount] = useState(p.amount == null ? '' : String(p.amount));
  const [endYear, setEndYear] = useState(yearValue(p.endTaxYear as number | null));
  const [increase, setIncrease] = useState<PlanIncreaseType>((p.increase as PlanIncreaseType) ?? 'none');
  const [increaseRate, setIncreaseRate] = useState(percentInput((p.increaseRate as number | null) ?? null));
  const [carryBack, setCarryBack] = useState(Boolean(p.carryBack));
  const [ticked, setTicked] = useState<string[]>(group ? group.scenarioIds : [openScenarioId]);
  const [errors, setErrors] = useState<Partial<Record<Key, string>>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // a VCT subscription can't be carried back (EIS and SEIS can: ITA 2007 ss158(3), 257AB(5))
  const canCarryBack = scheme !== 'vct';
  const rises: PlanIncreaseType = endYear === '' ? 'none' : increase;
  const values = {
    caseId, personId: null, eventType: 'investment_subscription', investmentId: holdingId, triggerKind: 'tax_year', triggerValue: yearOf(firstYear) as number,
    params: {
      // a subscription made once has nothing to increase
      amount: parseMoney(amount) ?? null, endTaxYear: yearOf(endYear), increase: rises, increaseRate: rises === 'fixed' ? parsePercent(increaseRate) ?? null : null,
      carryBack: canCarryBack && carryBack,
    },
  } as Omit<ScenarioEventSave, 'scenarioId'>;

  function pickPerson(id: string) {
    setPersonId(id);
    const s = holdingsOf(id, scheme).length ? scheme : firstScheme(id);
    setScheme(s);
    setHoldingId(holdingsOf(id, s)[0]?.id ?? '');
  }
  function pickScheme(s: VentureScheme) {
    setScheme(s);
    setHoldingId(holdingsOf(personId, s)[0]?.id ?? '');
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    const r = ScenarioEventSaveSchema.safeParse({ ...values, scenarioId: ticked[0] ?? openScenarioId });
    const errs: Partial<Record<Key, string>> = {};
    if (!r.success) {
      for (const i of r.error.issues) {
        const k = String(i.path[0] === 'params' ? i.path[1] : i.path[0]) as Key;
        errs[k] ??= i.message;
      }
    }
    const changes = copyChanges(group, ticked, values, events);
    if (!changes.ok) errs.scenarios = changes.error;
    setErrors(errs);
    if (!r.success || !changes.ok) return;
    setError(null);
    setSaving(true);
    try {
      await onApply(changes);
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  const mine = holdingsOf(personId, scheme);
  const years = incomeYearChoices(caseStartTaxYear, [first?.triggerValue ?? null, (p.endTaxYear as number | null) ?? null]);
  const yearSelect = (id: string, k: Key, text: string, value: string, set: (v: string) => void, blank: string | null) => (
    <Field id={id} label={text} optional={blank != null} error={errors[k]}>
      <NativeSelect id={id} value={value} onChange={(e) => set(e.target.value)} {...invalid(id, errors[k])}>
        {blank != null && <option value="">{blank}</option>}
        {years.map((y) => <option key={y} value={String(y)}>{taxYearLabel(y)}</option>)}
      </NativeSelect>
    </Field>
  );

  return (
    <form id={formId} aria-label={label} noValidate onSubmit={submit}>
      <PanelSection title="Into">
        <div className="grid gap-3.5 sm:grid-cols-2">
          <div className="sm:col-span-2"><ChoiceField id="sub-person" label="Whose" options={whose} value={personId} onChange={pickPerson} /></div>
          <div className="sm:col-span-2"><ChoiceField id="sub-scheme" label="Type" options={SCHEMES} value={scheme} onChange={pickScheme} /></div>
          <div className="sm:col-span-2">
            <Field id="sub-holding" label="Holding" error={errors.investmentId}>
              <NativeSelect id="sub-holding" value={holdingId} onChange={(e) => setHoldingId(e.target.value)} disabled={mine.length === 0} {...invalid('sub-holding', errors.investmentId)}>
                {mine.length === 0 && <option value="">Add a {SCHEMES.find((s) => s.value === scheme)!.label} holding on Assets first</option>}
                {mine.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
              </NativeSelect>
            </Field>
          </div>
        </div>
      </PanelSection>

      <PanelSection title="How much">
        <div className="grid gap-3.5 sm:grid-cols-2">
          <PanelInput id="sub-amount" label="Amount a year" kind="money" value={amount} onChange={setAmount} error={errors.amount} />
          {canCarryBack && (
            <div className="flex items-start gap-2.5 sm:col-span-2">
              <Switch id="sub-carry-back" checked={carryBack} onCheckedChange={setCarryBack} />
              <Label htmlFor="sub-carry-back" className="text-[13.5px] font-normal leading-snug text-ink">Carry back to the previous year (EIS, SEIS)</Label>
            </div>
          )}
          <p className="rounded-lg bg-surface-muted px-2.5 py-2 text-[12.5px] leading-snug text-ink-2 sm:col-span-2">
            Relief rates, limits and holding periods come from Settings. Each year’s payment becomes a subscription lot on the holding.
          </p>
        </div>
      </PanelSection>

      <PanelSection title="When">
        <div className="grid gap-3.5 sm:grid-cols-2">
          {yearSelect('sub-first', 'triggerValue', 'First tax year', firstYear, setFirstYear, null)}
          {yearSelect('sub-last', 'endTaxYear', 'Last tax year', endYear, setEndYear, 'Once only')}
          {endYear !== '' && (
            <div className="sm:col-span-2"><ChoiceField id="sub-increase" label="Increases" options={INCREASES} value={increase} onChange={setIncrease} error={errors.increase} /></div>
          )}
          {endYear !== '' && increase === 'fixed' && <PanelInput id="sub-increase-rate" label="Increase a year" kind="pct" value={increaseRate} onChange={setIncreaseRate} error={errors.increaseRate} />}
        </div>
      </PanelSection>

      <PanelSection title="In which scenarios" note="Saved once for each scenario ticked; change one later without changing the others.">
        <div className="space-y-2.5">
          {scenarios.map((s) => (
            <div key={s.id} className="flex items-start gap-2.5">
              <Switch id={`sub-in-${s.id}`} checked={ticked.includes(s.id)} onCheckedChange={(on) => setTicked(on ? [...ticked, s.id] : ticked.filter((x) => x !== s.id))} />
              <Label htmlFor={`sub-in-${s.id}`} className="text-[13.5px] font-normal leading-snug text-ink">{s.name}</Label>
            </div>
          ))}
          {errors.scenarios && <p className="text-sm text-danger">{errors.scenarios}</p>}
        </div>
      </PanelSection>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </form>
  );
}
