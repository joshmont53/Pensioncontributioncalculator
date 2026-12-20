import { useDeferredValue, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import {
  ScenarioEventSaveSchema, addYears, annuityPaymentText, eventParams, firstYearAged, taxYearLabel,
  type AnnuityCharge, type AnnuityFrequency, type AnnuityPortion, type AnnuityTaxFreeCash, type AnnuityTiming, type BoughtAnnuityIncrease,
  type DcAnnuityParams, type DcPension, type Person, type ScenarioEvent, type ScenarioEventSave,
} from '@calc/core/cashflow';
import { ChoiceField, Field, NativeSelect, Notice, SubForm } from '../../kit';
import { toRepositoryError } from '../data/errors';
import { plansEndingAt } from '../dcWithdrawals';
import { formatMoney } from '../../format';
import { parseMoney, parsePercent, percentInput } from '../incomes';
import { fullName } from '../clients';
import { PanelInput } from './panelFields';

type ScenarioRef = { id: string; name: string; caseId: string };

/** What buying the annuity would do in a scenario (FAT-200): from that scenario's projection with this decision in it. */
export interface AnnuityPreview {
  bought: import('@calc/core/cashflow').BoughtAnnuity | null;
  /** Why it isn't bought, if it isn't. */
  warnings: string[];
  /** The holder's lump sum allowance and what's used of it before the purchase. */
  lsa: { of: number; usedBefore: number } | null;
}
export type PreviewAnnuity = (scenarioId: string, draft: ScenarioEvent) => AnnuityPreview | null;

type Key = 'triggerValue' | 'portionAmount' | 'portionPercent' | 'taxFreeCashAmount' | 'increaseRate' | 'rate' | 'provider' | 'jointLifePersonId' | 'jointLifeRate' | 'chargeAmount' | 'chargePercent';

const whole = (t: string) => (t.trim() === '' ? null : /^\d+$/.test(t.trim()) ? Number(t) : Number.NaN);
const pct = (r: number) => `${Number((r * 100).toFixed(2))}%`; // not-config: as a percentage, to 2 decimal places
const YEARS_SHOWN = 60; // not-config(not a tax figure): tax years offered from the case's first

const PORTIONS: { value: AnnuityPortion; label: string }[] = [{ value: 'all', label: 'All of it' }, { value: 'amount', label: 'An amount' }, { value: 'percent', label: 'A percentage' }];
const TFC: { value: AnnuityTaxFreeCash; label: string }[] = [{ value: 'max', label: 'The most (25%)' }, { value: 'amount', label: 'An amount' }, { value: 'none', label: 'None' }];
const INCREASES: { value: BoughtAnnuityIncrease; label: string }[] = [{ value: 'none', label: 'Level' }, { value: 'rpi', label: 'RPI' }, { value: 'cpi', label: 'CPI' }, { value: 'fixed', label: 'Fixed rate' }];
const PAID: { value: AnnuityFrequency; label: string }[] = [{ value: 'monthly', label: 'Monthly' }, { value: 'annual', label: 'Annually' }];
const TIMING: { value: AnnuityTiming; label: string }[] = [{ value: 'advance', label: 'In advance' }, { value: 'arrears', label: 'In arrears' }];
const GUARANTEES: { value: '0' | '5' | '10'; label: string }[] = [{ value: '0', label: 'None' }, { value: '5', label: '5 years' }, { value: '10', label: '10 years' }];
const CHARGES: { value: AnnuityCharge; label: string }[] = [{ value: 'none', label: 'None' }, { value: 'amount', label: 'An amount' }, { value: 'percent', label: 'A percentage' }];

/**
 * Annuitise (FAT-200), as on the FAT-200 board: buy an annuity from the pot in this scenario, at an age or in a tax
 * year, with all or part of it, the tax-free cash, increases, the rate (blank: Settings), payment, guarantee, joint life
 * and a charge. A worked line shows what it buys, from this scenario's projection with the decision in it.
 */
export function DcAnnuityForm({ typeField, scenario, pot, holder, people, event, otherPlans, firstYear, previewAnnuity, onSave, onDone, onDelete }: {
  typeField: ReactNode; scenario: ScenarioRef; pot: DcPension; holder: Person | null; people: Person[]; event: ScenarioEvent | null;
  /** The scenario's other withdrawal plans for the pot: all of it ends them. */
  otherPlans: ScenarioEvent[];
  firstYear: number;
  previewAnnuity?: PreviewAnnuity;
  onSave: (id: string | null, values: ScenarioEventSave) => Promise<void>; onDone: () => void; onDelete?: () => void;
}) {
  const current = event ? eventParams(event) : null;
  const p: Partial<DcAnnuityParams> = current?.ok && current.eventType === 'dc_annuity' ? current.params : {};
  const s = (n: number | null | undefined) => (n == null ? '' : String(n));
  const [when, setWhen] = useState<'age' | 'tax_year'>(event?.triggerKind === 'tax_year' ? 'tax_year' : 'age');
  const [age, setAge] = useState(event?.triggerKind === 'age' ? s(event.triggerValue) : '');
  const [year, setYear] = useState(event?.triggerKind === 'tax_year' ? s(event.triggerValue) : '');
  const [portion, setPortion] = useState<AnnuityPortion>(p.portion ?? 'all');
  const [portionAmount, setPortionAmount] = useState(s(p.portionAmount));
  const [portionPercent, setPortionPercent] = useState(percentInput(p.portionPercent ?? null));
  const [tfc, setTfc] = useState<AnnuityTaxFreeCash>(p.taxFreeCash ?? 'max');
  const [tfcAmount, setTfcAmount] = useState(s(p.taxFreeCashAmount));
  const [increase, setIncrease] = useState<BoughtAnnuityIncrease>(p.increase ?? 'none');
  const [increaseRate, setIncreaseRate] = useState(percentInput(p.increaseRate ?? null));
  const [rate, setRate] = useState(percentInput(p.rate ?? null));
  const [provider, setProvider] = useState(p.provider ?? '');
  const [frequency, setFrequency] = useState<AnnuityFrequency>(p.frequency ?? 'monthly');
  const [timing, setTiming] = useState<AnnuityTiming>(p.timing ?? 'advance');
  const [guarantee, setGuarantee] = useState<'0' | '5' | '10'>(String(p.guaranteeYears ?? 0) as '0' | '5' | '10');
  const [joint, setJoint] = useState<string>(p.jointLifePersonId ?? '');
  const [jointRate, setJointRate] = useState(percentInput(p.jointLifeRate ?? 0.5));
  const [charge, setCharge] = useState<AnnuityCharge>(p.charge ?? 'none');
  const [chargeAmount, setChargeAmount] = useState(s(p.chargeAmount));
  const [chargePercent, setChargePercent] = useState(percentInput(p.chargePercent ?? null));
  const [errors, setErrors] = useState<Partial<Record<Key, string>>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const name = holder?.firstName ?? 'They';
  const her = holder?.sex === 'male' ? 'his' : holder?.sex === 'female' ? 'her' : 'their';
  const others = people.filter((x) => x.id !== pot.personId && !x.archivedAt);
  const params: DcAnnuityParams = {
    portion, portionAmount: portion === 'amount' ? parseMoney(portionAmount) ?? null : null, portionPercent: portion === 'percent' ? parsePercent(portionPercent) ?? null : null,
    taxFreeCash: tfc, taxFreeCashAmount: tfc === 'amount' ? parseMoney(tfcAmount) ?? null : null,
    increase, increaseRate: increase === 'fixed' ? parsePercent(increaseRate) ?? null : null,
    rate: rate.trim() === '' ? null : parsePercent(rate) ?? Number.NaN, provider: provider.trim() || null,
    frequency, timing, guaranteeYears: Number(guarantee),
    jointLifePersonId: joint || null, jointLifeRate: joint ? parsePercent(jointRate) ?? null : null,
    charge, chargeAmount: charge === 'amount' ? parseMoney(chargeAmount) ?? null : null, chargePercent: charge === 'percent' ? parsePercent(chargePercent) ?? null : null,
  };
  const triggerValue = (when === 'age' ? whole(age) : whole(year)) as number;
  const values = {
    caseId: scenario.caseId, scenarioId: scenario.id, personId: pot.personId, eventType: 'dc_annuity', dcPensionId: pot.id,
    triggerKind: when, triggerValue, params,
  } as ScenarioEventSave;

  // the worked line: this scenario's projection with the decision as it stands
  const deferred = useDeferredValue(JSON.stringify(values));
  const preview = useMemo(() => {
    if (!previewAnnuity) return null;
    const v = JSON.parse(deferred) as ScenarioEventSave & { params: DcAnnuityParams; triggerKind: 'age' | 'tax_year'; triggerValue: number };
    if (!ScenarioEventSaveSchema.safeParse(v).success) return null;
    const draft = {
      ...v, id: event?.id ?? 'draft-annuity', ownerId: '', statePensionId: null, dbPensionId: null, investmentId: null, propertyId: null, bondId: null, assetId: null, targetAssetId: null,
      outgoingId: null, liabilityId: null, policyId: null, sortOrder: event?.sortOrder ?? 0, createdAt: '', updatedAt: '',
    } as ScenarioEvent;
    return previewAnnuity(scenario.id, draft);
  }, [deferred, previewAnnuity, scenario.id, event?.id, event?.sortOrder]);
  const b = preview?.bought ?? null;

  const ageHint = (() => {
    const a = whole(age);
    if (when !== 'age' || !holder?.dateOfBirth || a == null || Number.isNaN(a)) return undefined;
    const y = firstYearAged(holder.dateOfBirth, a);
    const [yy, mm, dd] = addYears(holder.dateOfBirth, a).split('-').map(Number);
    const day = new Date(Date.UTC(yy, mm - 1, dd)).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
    return `${name} is ${a} on ${day}, so it’s bought at the start of ${taxYearLabel(y)}.`;
  })();
  const purchaseYear = b?.taxYear ?? (when === 'tax_year' ? whole(year) : holder?.dateOfBirth && whole(age) ? firstYearAged(holder.dateOfBirth, whole(age)!) : null);
  const lsa = preview?.lsa;
  const tfcHint = `Up to the plan’s tax-free cash rate of what’s used, within ${name}’s lump sum allowance${lsa ? ` (${formatMoney(lsa.of)}, ${lsa.usedBefore > 0 ? `${formatMoney(lsa.usedBefore)} used` : 'none used'})` : ''}. It goes to ${her} cash; the rest buys the annuity.`;
  const rising = increase === 'none' ? 'level' : increase === 'fixed' ? `rising ${pct(params.increaseRate ?? 0)} a year` : `rising with ${increase.toUpperCase()}`;
  const worked = b && (
    `At ${b.ageAtPurchase ?? '?'} (${taxYearLabel(b.taxYear)}) the pot is projected at ${formatMoney(b.potValue)}.${b.used < b.potValue - 0.005 ? ` ${formatMoney(b.used)} of it is used; the rest stays invested.` : ''} `
    + `Tax-free cash: ${b.taxFreeCash > 0 ? `${formatMoney(b.taxFreeCash)}, to ${name}’s cash` : 'none'}. `
    + `${b.charge > 0 ? `Charge: ${formatMoney(b.charge)}. ` : ''}`
    + `Purchase price: ${formatMoney(b.purchasePrice)} at ${pct(b.rate)} = ${formatMoney(b.annualAmount)} a year, ${rising}, paid ${annuityPaymentText(b.frequency, b.timing)}${b.frequency === 'monthly' ? ` (${formatMoney(b.annualAmount / 12)} a month)` : ''}. `
    + 'Taxed as pension income through PAYE. Buying a lifetime annuity doesn’t trigger the MPAA.'
  );
  const ending = portion === 'all' && purchaseYear ? plansEndingAt(otherPlans, purchaseYear) : [];

  async function submit(e: FormEvent) {
    e.preventDefault();
    const r = ScenarioEventSaveSchema.safeParse(values);
    const errs: Partial<Record<Key, string>> = {};
    if (!r.success) {
      for (const i of r.error.issues) {
        const k = String(i.path[0] === 'params' ? i.path[1] : i.path[0]) as Key;
        errs[k] ??= i.message;
      }
    }
    if (Number.isNaN(triggerValue) || triggerValue == null) errs.triggerValue ??= when === 'age' ? 'Enter the age' : 'Choose the tax year';
    setErrors(errs);
    if (!r.success) return;
    setError(null);
    setSaving(true);
    try {
      await onSave(event?.id ?? null, values);
      onDone();
    } catch (err) {
      setError(toRepositoryError(err).message);
    } finally {
      setSaving(false);
    }
  }

  const years = Array.from({ length: YEARS_SHOWN }, (_, i) => firstYear + i);
  return (
    <SubForm label={`${scenario.name}: annuity from ${pot.provider}`} onSubmit={submit} onCancel={onDone} saving={saving} onDelete={onDelete}>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2">{typeField}</div>
        <div className="sm:col-span-2">
          <ChoiceField id="ann-when" label="When" options={[{ value: 'age', label: 'At an age' }, { value: 'tax_year', label: 'In a tax year' }]} value={when} onChange={setWhen} />
        </div>
        {when === 'age'
          ? <PanelInput id="ann-age" label="At age" kind="num" value={age} onChange={setAge} error={errors.triggerValue} hint={ageHint} />
          : (
            <Field id="ann-year" label="In tax year" error={errors.triggerValue}>
              <NativeSelect id="ann-year" value={year} onChange={(e) => setYear(e.target.value)} aria-invalid={errors.triggerValue ? true : undefined}>
                <option value="">Choose a tax year</option>
                {years.map((y) => <option key={y} value={String(y)}>{taxYearLabel(y)}</option>)}
              </NativeSelect>
            </Field>
          )}
        <div className="sm:col-span-2">
          <ChoiceField id="ann-portion" label="How much of the pot" options={PORTIONS} value={portion} onChange={setPortion} hint="What isn’t used stays invested, and its other withdrawals carry on." />
        </div>
        {portion === 'amount' && <PanelInput id="ann-portion-amount" label="Amount" kind="money" value={portionAmount} onChange={setPortionAmount} error={errors.portionAmount} />}
        {portion === 'percent' && <PanelInput id="ann-portion-percent" label="Percentage of the pot" kind="pct" value={portionPercent} onChange={setPortionPercent} error={errors.portionPercent} />}
        <div className="sm:col-span-2">
          <ChoiceField id="ann-tfc" label="Tax-free cash" options={TFC} value={tfc} onChange={setTfc} hint={tfcHint} />
        </div>
        {tfc === 'amount' && <PanelInput id="ann-tfc-amount" label="Tax-free cash amount" kind="money" value={tfcAmount} onChange={setTfcAmount} error={errors.taxFreeCashAmount} />}
        <div className="sm:col-span-2">
          <ChoiceField id="ann-increase" label="Increases" options={INCREASES} value={increase} onChange={setIncrease} />
        </div>
        {increase === 'fixed' && <PanelInput id="ann-increase-rate" label="Increase a year" kind="pct" value={increaseRate} onChange={setIncreaseRate} error={errors.increaseRate} />}
        <PanelInput
          id="ann-rate" label="Annuity rate" kind="pct" optional value={rate} onChange={setRate} error={errors.rate}
          placeholder={b && params.rate == null ? `From Settings: ${pct(b.rate)}` : undefined}
          hint="A year’s annuity as a % of the purchase price. Blank: Settings’ single-life rate for her age, level or rising (RPI or CPI). For a fixed rate, a guarantee or joint life, enter the quoted rate."
        />
        <PanelInput id="ann-provider" label="Provider" kind="text" optional value={provider} onChange={setProvider} error={errors.provider} />
        <ChoiceField id="ann-paid" label="Paid" options={PAID} value={frequency} onChange={setFrequency} />
        <ChoiceField id="ann-timing" label="Timing" options={TIMING} value={timing} onChange={setTiming} />
        <div className="sm:col-span-2">
          <ChoiceField id="ann-guarantee" label="Guarantee period" options={GUARANTEES} value={guarantee} onChange={setGuarantee} />
        </div>
        <ChoiceField
          id="ann-joint" label="Joint life: paid on to" value={joint} onChange={setJoint} error={errors.jointLifePersonId}
          options={[{ value: '', label: 'No one' }, ...others.map((x) => ({ value: x.id, label: x.firstName || fullName(x) }))]}
        />
        {joint && (
          <PanelInput
            id="ann-joint-rate" label="At" kind="pct" value={jointRate} onChange={setJointRate} error={errors.jointLifeRate}
            hint={`Of ${name}’s annuity, after ${her} death. Paid from Phase 8.`}
          />
        )}
        <div className="sm:col-span-2">
          <ChoiceField id="ann-charge" label="Charge" options={CHARGES} value={charge} onChange={setCharge} hint="Taken from the purchase price." />
        </div>
        {charge === 'amount' && <PanelInput id="ann-charge-amount" label="Charge amount" kind="money" value={chargeAmount} onChange={setChargeAmount} error={errors.chargeAmount} />}
        {charge === 'percent' && <PanelInput id="ann-charge-percent" label="Charge" kind="pct" value={chargePercent} onChange={setChargePercent} error={errors.chargePercent} />}
        {worked && <p className="rounded-lg bg-surface px-2.5 py-2 text-[12.5px] leading-snug text-ink-2 sm:col-span-2">{worked}</p>}
        {!b && preview && preview.warnings.length > 0 && <Notice className="sm:col-span-2">{preview.warnings.join(' ')}</Notice>}
        {ending.length > 0 && (
          <Notice className="sm:col-span-2">
            The pot’s other withdrawals in this scenario stop when it’s bought: {ending.join('; ')}. Shortfall funding can’t draw the money used.
          </Notice>
        )}
      </div>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </SubForm>
  );
}
