import { useState, type FormEvent, type ReactNode } from 'react';
import { BOND_WRAPPERS, BondSaveSchema, type Bond, type BondSave, type BondWrapper, type Person } from '@calc/core/cashflow';
import type { BondAllowanceTerms } from '../bonds';
import { Button, Field, InlineForm, Input, NativeSelect } from '../../kit';
import { fullName } from '../clients';
import { toRepositoryError } from '../data/errors';
import { invalid } from '../formHelpers';
import { parseMoney, parsePercent, percentInput } from '../incomes';
import { BOND_WRAPPER_LABELS } from '../bonds';
import { ScenarioPlanSwitch, type ScenarioPlanTarget } from './ScenarioPlanSwitch';

const JOINT = 'joint';

type PremiumFields = { date: string; amount: string; segments: string };
type Fields = {
  name: string;
  wrapper: BondWrapper | '';
  value: string;
  valueAsAt: string;
  growthRate: string;
  annualCharge: string;
  premiums: PremiumFields[];
  withdrawalsToDate: string;
  gainsTaxed: string;
  allowanceAvailable: string;
  /** A person's id, or JOINT for the first two clients. */
  owner: string;
  /** The first client's share when joint, %. */
  firstShare: string;
  /** A new plan in the open scenario (FAT-172): no value, premiums or history of its own, its money comes from transfers. */
  scenarioPlan: boolean;
};
type ErrorKey = Exclude<keyof BondSave, 'premiums'> | 'firstShare' | 'premiums';
type Errors = Partial<Record<ErrorKey, string>>;
type PremiumErrors = Partial<Record<keyof PremiumFields, string>>[];

const moneyText = (n: number | null | undefined) => (n == null ? '' : String(n));
const blankPremium = (): PremiumFields => ({ date: '', amount: '', segments: '1' });

function fromRecord(b: Bond | undefined, people: Person[], valuationDate: string): Fields {
  const joint = (b?.owners.length ?? 0) > 1;
  const first = joint ? b!.owners.find((o) => o.personId === people[0]?.id) : undefined;
  return {
    name: b?.name ?? '',
    wrapper: b?.wrapper ?? '',
    value: moneyText(b?.value),
    valueAsAt: b?.valueAsAt ?? valuationDate,
    growthRate: percentInput(b?.growthRate ?? null),
    annualCharge: percentInput(b?.annualCharge ?? null),
    premiums: b ? b.premiums.map((p) => ({ date: p.date, amount: String(p.amount), segments: String(p.segments) })) : [blankPremium()],
    withdrawalsToDate: b && b.withdrawalsToDate > 0 ? String(b.withdrawalsToDate) : '',
    gainsTaxed: b && b.gainsTaxed > 0 ? String(b.gainsTaxed) : '',
    allowanceAvailable: moneyText(b?.allowanceAvailable),
    owner: joint ? JOINT : b?.owners[0]?.personId ?? (people.length === 1 ? people[0].id : ''),
    firstShare: first ? percentInput(first.share) : '50',
    scenarioPlan: b?.scenarioId != null,
  };
}

const whole = (v: string) => (v.trim() === '' ? undefined : Number(v.replace(/,/g, '')));

/**
 * Form values → what is saved. Blank growth uses the investment return setting; blank charges are none; a blank
 * allowance is worked out. A scenario's new bond is saved at nil, with no premiums or history, and that scenario.
 */
function toSave(f: Fields, people: Person[], caseId: string, clientId: string, notes: string | null, scenarioId: string | null): BondSave {
  const nil = scenarioId != null;
  const joint = f.owner === JOINT;
  const share = parsePercent(f.firstShare) as number;
  const owners = joint
    ? [{ personId: people[0].id, share }, { personId: people[1].id, share: 1 - share }]
    : f.owner ? [{ personId: f.owner, share: 1 }] : [];
  return {
    caseId, clientId,
    name: f.name,
    wrapper: f.wrapper as BondWrapper,
    value: nil ? 0 : (parseMoney(f.value) as number),
    valueAsAt: f.valueAsAt,
    growthRate: parsePercent(f.growthRate) ?? null,
    annualCharge: parsePercent(f.annualCharge) ?? null,
    premiums: nil ? [] : f.premiums.map((p) => ({ date: p.date, amount: parseMoney(p.amount) as number, segments: whole(p.segments) as number })),
    withdrawalsToDate: nil ? 0 : (parseMoney(f.withdrawalsToDate) ?? 0),
    gainsTaxed: nil ? 0 : (parseMoney(f.gainsTaxed) ?? 0),
    allowanceAvailable: nil ? null : (parseMoney(f.allowanceAvailable) ?? null),
    owners,
    notes,
    scenarioId,
  };
}

interface Props {
  caseId: string;
  clientId: string;
  valuationDate: string;
  /** Clients who can own it; joint ownership is between the first two. */
  people: Person[];
  record?: Bond;
  onSave: (values: BondSave) => Promise<void>;
  onDone: () => void;
  label: string;
  extra?: ReactNode;
  /** The withdrawal allowance's terms from the settings, for the wording. */
  allowance: BondAllowanceTerms;
  /** The open scenario: a bond added can be new in it. */
  scenario?: ScenarioPlanTarget | null;
}

/** Add or edit an investment bond, in place in the Assets section (FAT-93). Same rules as the asset tables. */
export function BondForm({ caseId, clientId, valuationDate, people, record, onSave, onDone, label, extra, allowance, scenario = null }: Props) {
  const [fields, setFields] = useState<Fields>(() => fromRecord(record, people, valuationDate));
  const [errors, setErrors] = useState<Errors>({});
  const [premiumErrors, setPremiumErrors] = useState<PremiumErrors>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const set = <K extends keyof Fields>(k: K, v: Fields[K]) => setFields((f) => ({ ...f, [k]: v }));
  const text = (k: keyof Fields) => (e: { target: { value: string } }) => set(k, e.target.value as never);
  const setPremium = (i: number, k: keyof PremiumFields, v: string) => set('premiums', fields.premiums.map((p, j) => (j === i ? { ...p, [k]: v } : p)));
  const box = (id: string, k: keyof Fields & ErrorKey, lab: string, hint?: string, type?: string) => (
    <Field id={id} label={lab} error={errors[k]} hint={hint}>
      <Input id={id} type={type} inputMode={type ? undefined : 'decimal'} value={fields[k] as string} onChange={text(k)} {...invalid(id, errors[k])} />
    </Field>
  );
  const joint = fields.owner === JOINT;

  async function submit(e: FormEvent) {
    e.preventDefault();
    const errs: Errors = {};
    const perPremium: PremiumErrors = fields.premiums.map(() => ({}));
    const share = parsePercent(fields.firstShare);
    if (joint && (share == null || Number.isNaN(share) || share <= 0 || share >= 1)) errs.firstShare = 'Enter a share between 0% and 100%';
    const scenarioId = record ? record.scenarioId : fields.scenarioPlan && scenario ? scenario.id : null;
    const values = toSave({ ...fields, firstShare: errs.firstShare ? '50' : fields.firstShare }, people, caseId, clientId, record?.notes ?? null, scenarioId);
    const parsed = BondSaveSchema.safeParse(values);
    if (!parsed.success) {
      for (const i of parsed.error.issues) {
        const [k, row, field] = i.path;
        if (k === 'premiums' && typeof row === 'number' && typeof field === 'string') perPremium[row][field as keyof PremiumFields] ??= i.message;
        else errs[String(k) as ErrorKey] ??= i.message;
      }
    }
    if (scenarioId == null) fields.premiums.forEach((p, i) => { if (!p.date) perPremium[i].date = 'Enter the date it was paid'; });
    if (!fields.owner) errs.owners = 'Choose who owns it';
    if (!fields.wrapper) errs.wrapper = 'Choose onshore or offshore';
    setErrors(errs);
    setPremiumErrors(perPremium);
    if (Object.keys(errs).length > 0 || perPremium.some((p) => Object.keys(p).length > 0)) return;
    setError(null);
    setSaving(true);
    try {
      await onSave(values);
      onDone();
    } catch (err) {
      setError(toRepositoryError(err).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <InlineForm label={label} onSubmit={submit} onCancel={onDone} saving={saving} submitLabel={record ? 'Save changes' : 'Add bond'} extra={extra}>
      <div className="grid gap-4 sm:grid-cols-3">
        {box('bond-name', 'name', 'Provider or policy name', undefined, 'text')}
        <Field id="bond-wrapper" label="Type" error={errors.wrapper} hint="Onshore: a UK insurer, with 20% treated as already paid on gains. Offshore: no tax inside the fund.">
          <NativeSelect id="bond-wrapper" value={fields.wrapper} onChange={text('wrapper')} {...invalid('bond-wrapper', errors.wrapper)}>
            <option value="">Choose…</option>
            {BOND_WRAPPERS.map((w) => <option key={w} value={w}>{BOND_WRAPPER_LABELS[w]}</option>)}
          </NativeSelect>
        </Field>
        <Field id="bond-owner" label="Owner" error={errors.owners} hint="The owners are the lives assured: the bond runs until the last of them dies.">
          <NativeSelect id="bond-owner" value={fields.owner} onChange={text('owner')} {...invalid('bond-owner', errors.owners)}>
            <option value="">Choose…</option>
            {people.map((p) => <option key={p.id} value={p.id}>{fullName(p)}</option>)}
            {people.length >= 2 && <option value={JOINT}>Joint: {fullName(people[0])} and {fullName(people[1])}</option>}
          </NativeSelect>
        </Field>
      </div>
      {joint && (
        <div className="grid gap-4 sm:grid-cols-3">
          {box('bond-share', 'firstShare', `${fullName(people[0])}’s share (%)`, `${fullName(people[1])} owns the rest.`)}
        </div>
      )}

      {scenario && (!record || fields.scenarioPlan) && (
        <ScenarioPlanSwitch id="bond-scenario-plan" scenario={scenario} checked={fields.scenarioPlan} onChange={(v) => set('scenarioPlan', v)} readOnly={Boolean(record)} />
      )}

      {!fields.scenarioPlan && <div className="grid gap-4 sm:grid-cols-3">
        {box('bond-value', 'value', 'Value (£)', 'Used as the value at the start of the first tax year.')}
        {box('bond-as-at', 'valueAsAt', 'As at', undefined, 'date')}
      </div>}

      <div className="grid gap-4 sm:grid-cols-3">
        {box('bond-growth', 'growthRate', 'Growth (% a year, optional)', 'After any tax inside the fund. Blank: the investment return setting.')}
        {box('bond-charge', 'annualCharge', 'Charges (% a year, optional)', 'Product and fund charges, on the value after growth.')}
      </div>

      {!fields.scenarioPlan && <>
      <fieldset className="space-y-2" aria-describedby="bond-premiums-hint">
        <legend className="text-sm font-medium text-ink">Premiums paid</legend>
        <p id="bond-premiums-hint" className="text-xs text-ink-muted">
          The first premium (when the bond started) and any top-ups, each with the segments it bought. Each premium builds up its own {allowance.rateText} withdrawal allowance for {allowance.years} policy years (the settings).
        </p>
        {fields.premiums.map((p, i) => (
          <div key={i} className="grid items-end gap-4 sm:grid-cols-[1fr_1fr_1fr_auto]">
            <Field id={`bond-premium-date-${i}`} label={`Premium ${i + 1}: paid on`} error={premiumErrors[i]?.date}>
              <Input id={`bond-premium-date-${i}`} type="date" value={p.date} onChange={(e) => setPremium(i, 'date', e.target.value)} {...invalid(`bond-premium-date-${i}`, premiumErrors[i]?.date)} />
            </Field>
            <Field id={`bond-premium-amount-${i}`} label={`Premium ${i + 1}: amount (£)`} error={premiumErrors[i]?.amount}>
              <Input id={`bond-premium-amount-${i}`} inputMode="decimal" value={p.amount} onChange={(e) => setPremium(i, 'amount', e.target.value)} {...invalid(`bond-premium-amount-${i}`, premiumErrors[i]?.amount)} />
            </Field>
            <Field id={`bond-premium-segments-${i}`} label={`Premium ${i + 1}: segments`} error={premiumErrors[i]?.segments}>
              <Input id={`bond-premium-segments-${i}`} inputMode="numeric" value={p.segments} onChange={(e) => setPremium(i, 'segments', e.target.value)} {...invalid(`bond-premium-segments-${i}`, premiumErrors[i]?.segments)} />
            </Field>
            {fields.premiums.length > 1
              ? <Button type="button" size="sm" variant="secondary" onClick={() => set('premiums', fields.premiums.filter((_, j) => j !== i))} aria-label={`Remove premium ${i + 1}`}>Remove</Button>
              : <span />}
          </div>
        ))}
        <Button type="button" size="sm" variant="secondary" onClick={() => set('premiums', [...fields.premiums, blankPremium()])}>Add a top-up</Button>
        {errors.premiums && <p role="alert" className="text-sm text-danger">{errors.premiums}</p>}
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium text-ink">Before the valuation date</legend>
        <div className="grid gap-4 sm:grid-cols-3">
          {box('bond-withdrawn', 'withdrawalsToDate', 'Withdrawals to date (£, optional)', 'Part surrenders already taken, for the gain on a later surrender.')}
          {box('bond-gains', 'gainsTaxed', 'Gains already taxed (£, optional)', `From earlier chargeable events, such as withdrawals over the ${allowance.rateText} allowance.`)}
          {box('bond-allowance', 'allowanceAvailable', 'Withdrawal allowance available (£, optional)', 'From the provider’s statement, this policy year’s included. Blank: worked out from the premiums less the withdrawals, assuming no excess so far.')}
        </div>
      </fieldset>
      </>}

      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </InlineForm>
  );
}
