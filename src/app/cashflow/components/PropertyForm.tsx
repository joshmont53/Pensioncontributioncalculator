import { useEffect, useRef, useState, type FormEvent } from 'react';
import { PROPERTY_USES, PropertySaveSchema, type Person, type Property, type PropertySave, type PropertyUse } from '@calc/core/cashflow';
import { ChoiceField, Input, PanelSection } from '../../kit';
import { USE_PILLS } from '../assetList';
import { toRepositoryError } from '../data/errors';
import { fieldErrors } from '../formHelpers';
import { parseMoney, parsePercent, percentInput } from '../incomes';
import { JOINT, OwnershipFields } from './OwnershipFields';
import { PanelInput, type BoxKind } from './panelFields';

type Fields = {
  name: string;
  propertyUse: PropertyUse;
  value: string;
  valueAsAt: string;
  growthRate: string;
  /** A person's id, or JOINT for the first two clients. */
  owner: string;
  /** The first client's share when joint, %. */
  firstShare: string;
  tenancy: 'in_common' | 'joint';
  purchasePrice: string;
  purchaseDate: string;
  purchaseCosts: string;
  capitalImprovements: string;
  /** Periods lived in as the main home (FAT-90); a blank end runs to the sale. */
  periods: { from: string; to: string }[];
  /** Mortgage interest a year (FAT-80; interim until Phase 4's mortgages). */
  annualFinanceCosts: string;
};
/** A new property's starting fields, from the Add asset page's product (FAT-188). */
export type PropertyPreset = Partial<Omit<Fields, 'periods'>>;
type ErrorKey = keyof PropertySave | 'firstShare';
type Errors = Partial<Record<ErrorKey, string>>;

const moneyText = (n: number | null | undefined) => (n == null ? '' : String(n));

function fromRecord(p: Property | undefined, people: Person[], valuationDate: string): Fields {
  const joint = (p?.owners.length ?? 0) > 1;
  const first = joint ? p!.owners.find((o) => o.personId === people[0]?.id) : undefined;
  return {
    name: p?.name ?? '',
    propertyUse: p?.propertyUse ?? 'buy_to_let',
    value: moneyText(p?.value),
    valueAsAt: p?.valueAsAt ?? valuationDate,
    growthRate: percentInput(p?.growthRate ?? null),
    owner: joint ? JOINT : p?.owners[0]?.personId ?? (people.length === 1 ? people[0].id : ''),
    firstShare: first ? percentInput(first.share) : '50',
    tenancy: p?.jointTenancy ? 'joint' : 'in_common',
    purchasePrice: moneyText(p?.purchasePrice),
    purchaseDate: p?.purchaseDate ?? '',
    purchaseCosts: moneyText(p?.purchaseCosts),
    capitalImprovements: moneyText(p?.capitalImprovements),
    periods: (p?.residencePeriods ?? []).map((r) => ({ from: r.fromDate, to: r.toDate ?? '' })),
    annualFinanceCosts: p && p.annualFinanceCosts > 0 ? String(p.annualFinanceCosts) : '',
  };
}

/** Form values → what is saved. Blank growth uses the property growth setting; blank purchase figures are unknown. */
function toSave(f: Fields, people: Person[], caseId: string, clientId: string, notes: string | null): PropertySave {
  const joint = f.owner === JOINT;
  // joint tenants own equal shares
  const share = joint && f.tenancy === 'joint' ? 0.5 : parsePercent(f.firstShare);
  const owners = joint
    ? [{ personId: people[0].id, share: share as number }, { personId: people[1].id, share: 1 - (share as number) }]
    : f.owner ? [{ personId: f.owner, share: 1 }] : [];
  return {
    caseId, clientId,
    name: f.name,
    propertyUse: f.propertyUse,
    value: parseMoney(f.value) as number,
    valueAsAt: f.valueAsAt,
    growthRate: parsePercent(f.growthRate) ?? null,
    owners,
    jointTenancy: joint && f.tenancy === 'joint',
    purchasePrice: parseMoney(f.purchasePrice) ?? null,
    purchaseDate: f.purchaseDate || null,
    purchaseCosts: parseMoney(f.purchaseCosts) ?? null,
    capitalImprovements: parseMoney(f.capitalImprovements) ?? null,
    residencePeriods: f.periods.map((r) => ({ fromDate: r.from, toDate: r.to || null })),
    // not for the home: its interest isn't a cost of letting
    annualFinanceCosts: f.propertyUse === 'main_residence' ? 0 : (parseMoney(f.annualFinanceCosts) ?? 0),
    notes,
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
  record?: Property;
  onSave: (values: PropertySave) => Promise<void>;
  onDone: () => void;
  label: string;
  /** A new property's starting fields. */
  preset?: PropertyPreset;
  /** Told the values as they're typed, unchecked (the Add asset page's live preview). */
  onChange?: (values: PropertySave) => void;
}

/** Add or edit a property (FAT-78; as the FactAssets board from FAT-188). Same rules as the asset tables. */
export function PropertyForm({ formId, caseId, clientId, valuationDate, people, record, onSave, onDone, label, preset, onChange }: Props) {
  const [fields, setFields] = useState<Fields>(() => ({ ...fromRecord(record, people, valuationDate), ...(record ? {} : preset) }));
  const [errors, setErrors] = useState<Errors>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const changed = useRef(onChange);
  changed.current = onChange;
  useEffect(() => {
    if (!changed.current) return;
    changed.current(toSave(fields, people, caseId, clientId, record?.notes ?? null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fields]);

  const set = <K extends keyof Fields>(k: K, v: Fields[K]) => setFields((f) => ({ ...f, [k]: v }));
  const input = (id: string, k: keyof Fields & ErrorKey, lab: string, kind: BoxKind, opts: { optional?: boolean; hint?: string; placeholder?: string } = {}) => (
    <PanelInput id={id} label={lab} kind={kind} value={fields[k] as string} onChange={(v) => set(k, v as never)} error={errors[k]} {...opts} />
  );
  const joint = fields.owner === JOINT;
  const setPeriod = (i: number, k: 'from' | 'to', v: string) => set('periods', fields.periods.map((r, j) => (j === i ? { ...r, [k]: v } : r)));

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    const errs: Errors = {};
    const share = parsePercent(fields.firstShare);
    if (joint && fields.tenancy === 'in_common' && (share == null || Number.isNaN(share) || share <= 0 || share >= 1)) errs.firstShare = 'Enter a share between 0% and 100%';
    const values = toSave({ ...fields, firstShare: errs.firstShare ? '50' : fields.firstShare }, people, caseId, clientId, record?.notes ?? null);
    const parsed = PropertySaveSchema.safeParse(values);
    Object.assign(errs, parsed.success ? {} : fieldErrors<ErrorKey>(parsed.error.issues));
    if (!fields.owner) errs.owners = 'Choose who owns it';
    setErrors(errs);
    if (Object.keys(errs).length > 0) return;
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

  const purchaseErrors = Boolean(errors.purchasePrice || errors.purchaseDate || errors.purchaseCosts || errors.capitalImprovements || errors.residencePeriods || errors.annualFinanceCosts);
  return (
    <form id={formId} aria-label={label} noValidate onSubmit={submit}>
      <PanelSection title="The property">
        <div className="grid gap-3.5 sm:grid-cols-2">
          {input('property-name', 'name', 'Name', 'text', { hint: 'Its name or address.' })}
          <div className="sm:col-span-2">
            <ChoiceField
              id="property-use" label="Use" error={errors.propertyUse} hint="Buy-to-let and holiday lets have rental income; add it under Income."
              options={PROPERTY_USES.map((u) => ({ value: u, label: USE_PILLS[u] }))} value={fields.propertyUse} onChange={(v: PropertyUse) => set('propertyUse', v)}
            />
          </div>
          {input('property-value', 'value', 'Value', 'money', { hint: 'Used as the value at the start of the first tax year.' })}
          {input('property-as-at', 'valueAsAt', 'Valued at', 'date')}
          {input('property-growth', 'growthRate', 'Growth a year', 'pct', { optional: true, placeholder: 'Property growth assumption', hint: 'Blank: the property growth setting.' })}
        </div>
      </PanelSection>

      <PanelSection title="Ownership">
        <OwnershipFields
          idPrefix="property" people={people} owner={fields.owner} onOwner={(v) => set('owner', v)} allowJoint
          share={fields.firstShare} onShare={(v) => set('firstShare', v)} showShare={fields.tenancy === 'in_common'} errors={errors}
          hint="Rent is split by the owners’ shares and taxed on each."
        >
          <div className="sm:col-span-2">
            <ChoiceField
              id="property-tenancy" label="Held as" error={errors.jointTenancy} hint="Joint tenants own equal shares, and a share passes to the other owner on death."
              options={[{ value: 'joint', label: 'Joint tenants' }, { value: 'in_common', label: 'Tenants in common' }]} value={fields.tenancy}
              onChange={(v: 'joint' | 'in_common') => set('tenancy', v)}
            />
          </div>
        </OwnershipFields>
      </PanelSection>

      <PanelSection title="Purchase, for capital gains tax" more forceOpen={purchaseErrors}>
        <div className="grid gap-3.5 sm:grid-cols-2">
          {input('property-price', 'purchasePrice', 'Purchase price', 'money', { optional: true, hint: 'Needed to work out the gain on a sale. For an inherited property, its value then.' })}
          {input('property-bought', 'purchaseDate', 'Purchase date', 'date', { optional: true })}
          {input('property-costs', 'purchaseCosts', 'Purchase costs', 'money', { optional: true, hint: 'Stamp duty, legal and survey fees.' })}
          {input('property-improvements', 'capitalImprovements', 'Capital improvements', 'money', { optional: true, hint: 'Extensions and other improvements, not repairs. Part of the base cost.' })}
          <div role="group" aria-label="Lived in as the main home" className="space-y-2 sm:col-span-2">
            <p className="text-sm font-medium text-ink">Lived in as the main home <span className="font-normal text-ink-muted">(optional)</span></p>
            <p className="text-xs text-ink-muted">
              For private residence relief on a sale. Leave empty for a main residence lived in throughout. Add any time HMRC treats as lived in
              (working abroad, up to 4 years working elsewhere in the UK, up to 3 years for any reason). The last 9 months always count. A blank To runs to the sale.
            </p>
            {fields.periods.length > 0 && <div className="grid grid-cols-[1fr_1fr_32px] gap-2 text-xs text-ink-muted"><span>From</span><span>To</span><span /></div>}
            {fields.periods.map((r, i) => (
              <div key={i} className="grid grid-cols-[1fr_1fr_32px] items-start gap-2">
                <Input aria-label={`Period ${i + 1}: from`} type="date" value={r.from} onChange={(e) => setPeriod(i, 'from', e.target.value)} />
                <Input aria-label={`Period ${i + 1}: to`} type="date" value={r.to} onChange={(e) => setPeriod(i, 'to', e.target.value)} />
                <button type="button" aria-label={`Remove period ${i + 1}`} onClick={() => set('periods', fields.periods.filter((_, j) => j !== i))} className="h-9 rounded-md text-lg text-ink-muted hover:text-ink">×</button>
              </div>
            ))}
            <button type="button" onClick={() => set('periods', [...fields.periods, { from: '', to: '' }])} className="text-[13px] font-medium text-brand hover:underline">+ Add another</button>
            {errors.residencePeriods && <p role="alert" className="text-sm text-danger">{errors.residencePeriods}</p>}
          </div>
          {fields.propertyUse !== 'main_residence' && input(
            'property-interest', 'annualFinanceCosts', 'Mortgage interest a year', 'money', {
              optional: true,
              hint: fields.propertyUse === 'commercial' || fields.propertyUse === 'land'
                ? 'Interest only, not repayments. Taken off the rent as an expense. Mortgages themselves come with liabilities (Phase 4).'
                : 'Interest only, not repayments. On a let home it isn’t taken off the rent: it gives a basic rate tax reduction (Section 24). Mortgages themselves come with liabilities (Phase 4).',
            },
          )}
        </div>
      </PanelSection>

      {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
    </form>
  );
}
