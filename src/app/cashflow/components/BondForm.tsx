import { useEffect, useRef, useState, type FormEvent } from 'react';
import { BOND_WRAPPERS, BondSaveSchema, type Bond, type BondSave, type BondWrapper, type Person } from '@calc/core/cashflow';
import type { BondAllowanceTerms } from '../bonds';
import { ChoiceField, Input, PanelSection } from '../../kit';
import { BOND_PILLS } from '../assetList';
import { toRepositoryError } from '../data/errors';
import { invalid } from '../formHelpers';
import { parseMoney, parsePercent, percentInput } from '../incomes';
import { JOINT, OwnershipFields } from './OwnershipFields';
import { PanelInput, type BoxKind } from './panelFields';
import { ScenarioPlanSwitch, type ScenarioPlanTarget } from './ScenarioPlanSwitch';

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
/** A new bond's starting fields, from the Add asset page's product (FAT-188). */
export type BondPreset = Partial<Omit<Fields, 'premiums'>>;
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
 * Form values → what is saved. Blank growth uses the investment bond return setting; blank charges are none; a blank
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
  /** The record panel's (or the Add asset page's) Save submits this form. */
  formId: string;
  caseId: string;
  clientId: string;
  valuationDate: string;
  /** Clients who can own it; joint ownership is between the first two. */
  people: Person[];
  record?: Bond;
  onSave: (values: BondSave) => Promise<void>;
  onDone: () => void;
  label: string;
  /** The withdrawal allowance's terms (the settings), for the notes. */
  allowance: BondAllowanceTerms;
  /** The open scenario: a bond added can be new in it. */
  scenario?: ScenarioPlanTarget | null;
  /** A new bond's starting fields. */
  preset?: BondPreset;
  /** Told the values as they're typed, unchecked (the Add asset page's live preview). */
  onChange?: (values: BondSave) => void;
}

/** Add or edit an investment bond, in place in the Assets section (FAT-93). Same rules as the asset tables. */
export function BondForm({ formId, caseId, clientId, valuationDate, people, record, onSave, onDone, label, allowance, scenario = null, preset, onChange }: Props) {
  const [fields, setFields] = useState<Fields>(() => ({ ...fromRecord(record, people, valuationDate), ...(record ? {} : preset) }));
  const [errors, setErrors] = useState<Errors>({});
  const [premiumErrors, setPremiumErrors] = useState<PremiumErrors>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const changed = useRef(onChange);
  changed.current = onChange;
  useEffect(() => {
    if (!changed.current) return;
    const scenarioId = record ? record.scenarioId : fields.scenarioPlan && scenario ? scenario.id : null;
    changed.current(toSave(fields, people, caseId, clientId, record?.notes ?? null, scenarioId));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fields]);

  const set = <K extends keyof Fields>(k: K, v: Fields[K]) => setFields((f) => ({ ...f, [k]: v }));
  const setPremium = (i: number, k: keyof PremiumFields, v: string) => set('premiums', fields.premiums.map((p, j) => (j === i ? { ...p, [k]: v } : p)));
  const input = (id: string, k: keyof Fields & ErrorKey, lab: string, kind: BoxKind, opts: { optional?: boolean; hint?: string; placeholder?: string } = {}) => (
    <PanelInput id={id} label={lab} kind={kind} value={fields[k] as string} onChange={(v) => set(k, v as never)} error={errors[k]} {...opts} />
  );
  const joint = fields.owner === JOINT;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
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

  const cell = (i: number, k: keyof PremiumFields, name: string, type?: string) => {
    const id = `bond-premium-${k}-${i}`;
    const err = premiumErrors[i]?.[k];
    return (
      <div className="min-w-0">
        <Input id={id} aria-label={`Premium ${i + 1}: ${name}`} type={type} inputMode={type ? undefined : 'decimal'} value={fields.premiums[i][k]} onChange={(e) => setPremium(i, k, e.target.value)} {...invalid(id, err)} />
        {err && <p id={`${id}-error`} className="mt-1 text-xs text-danger">{err}</p>}
      </div>
    );
  };
  const historyErrors = Boolean(errors.withdrawalsToDate || errors.gainsTaxed || errors.allowanceAvailable);

  return (
    <form id={formId} aria-label={label} noValidate onSubmit={submit}>
      <PanelSection title="The bond">
        <div className="grid gap-3.5 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <ChoiceField
              id="bond-wrapper" label="Type" error={errors.wrapper} hint="Onshore: a UK insurer, with 20% treated as already paid on gains. Offshore: no tax inside the fund."
              options={BOND_WRAPPERS.map((w) => ({ value: w, label: BOND_PILLS[w] }))} value={fields.wrapper || null} onChange={(v: BondWrapper) => set('wrapper', v)}
            />
          </div>
          {input('bond-name', 'name', 'Name', 'text')}
          {!fields.scenarioPlan && (
            <>
              {input('bond-value', 'value', 'Value', 'money', { hint: 'Used as the value at the start of the first tax year.' })}
              {input('bond-as-at', 'valueAsAt', 'Valued at', 'date')}
            </>
          )}
          {input('bond-growth', 'growthRate', 'Growth a year', 'pct', { optional: true, hint: 'After any tax inside the fund. Blank: the investment bond return setting.' })}
          {input('bond-charge', 'annualCharge', 'Annual charge', 'pct', { optional: true, hint: 'Product and fund charges, on the value after growth.' })}
        </div>
      </PanelSection>

      {!fields.scenarioPlan && (
        <>
          <PanelSection title="Premiums" note={`Each premium starts its own ${allowance.rateText} allowance, for ${allowance.years} policy years (the settings): the first premium, when the bond started, and any top-ups.`}>
            <div role="group" aria-label="Premiums" className="space-y-2">
              <div className="grid grid-cols-[1fr_1fr_1fr_32px] gap-2 text-xs text-ink-muted"><span>Paid on</span><span>Amount</span><span>Segments</span><span /></div>
              {fields.premiums.map((_, i) => (
                <div key={i} className="grid grid-cols-[1fr_1fr_1fr_32px] items-start gap-2">
                  {cell(i, 'date', 'paid on', 'date')}
                  {cell(i, 'amount', 'amount')}
                  {cell(i, 'segments', 'segments')}
                  <button
                    type="button" aria-label={`Remove premium ${i + 1}`} disabled={fields.premiums.length === 1}
                    onClick={() => set('premiums', fields.premiums.filter((_, j) => j !== i))}
                    className="h-9 rounded-md text-lg text-ink-muted hover:text-ink disabled:opacity-30"
                  >×</button>
                </div>
              ))}
              <button type="button" onClick={() => set('premiums', [...fields.premiums, blankPremium()])} className="text-[13px] font-medium text-brand hover:underline">+ Add another</button>
              {errors.premiums && <p role="alert" className="text-sm text-danger">{errors.premiums}</p>}
            </div>
          </PanelSection>

          <PanelSection title="History before the valuation date" more forceOpen={historyErrors}>
            <div className="grid gap-3.5 sm:grid-cols-2">
              {input('bond-withdrawn', 'withdrawalsToDate', 'Withdrawals to date', 'money', { optional: true, hint: 'Part surrenders already taken, for the gain on a later surrender.' })}
              {input('bond-gains', 'gainsTaxed', 'Gains already taxed', 'money', { optional: true, hint: `From earlier chargeable events, such as withdrawals over the ${allowance.rateText} allowance.` })}
              {input('bond-allowance', 'allowanceAvailable', `${allowance.rateText} allowance available`, 'money', { optional: true, hint: 'From the provider’s statement, this policy year’s included. Blank: worked out from the premiums less the withdrawals, assuming no excess so far.' })}
            </div>
          </PanelSection>
        </>
      )}

      <PanelSection title="Ownership">
        <OwnershipFields
          idPrefix="bond" people={people} owner={fields.owner} onOwner={(v) => set('owner', v)} allowJoint
          share={fields.firstShare} onShare={(v) => set('firstShare', v)} errors={errors}
          hint="The owners are the lives assured: the bond runs until the last of them dies."
        />
        {scenario && (!record || fields.scenarioPlan) && (
          <div className="mt-3.5">
            <ScenarioPlanSwitch id="bond-scenario-plan" scenario={scenario} checked={fields.scenarioPlan} onChange={(v) => set('scenarioPlan', v)} readOnly={Boolean(record)} />
          </div>
        )}
      </PanelSection>

      {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
    </form>
  );
}
