import { useState, type FormEvent, type ReactNode } from 'react';
import { PROPERTY_USES, PropertySaveSchema, type Person, type Property, type PropertySave, type PropertyUse } from '@calc/core/cashflow';
import { Button, Field, InlineForm, Input, NativeSelect } from '../../kit';
import { fullName } from '../clients';
import { toRepositoryError } from '../data/errors';
import { fieldErrors, invalid } from '../formHelpers';
import { parseMoney, parsePercent, percentInput } from '../incomes';
import { PROPERTY_USE_LABELS } from '../properties';

const JOINT = 'joint';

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
  caseId: string;
  clientId: string;
  valuationDate: string;
  /** Clients who can own it; joint ownership is between the first two. */
  people: Person[];
  record?: Property;
  onSave: (values: PropertySave) => Promise<void>;
  onDone: () => void;
  label: string;
  extra?: ReactNode;
}

/** Add or edit a property, in place in the Assets section (FAT-78). Same rules as the asset tables. */
export function PropertyForm({ caseId, clientId, valuationDate, people, record, onSave, onDone, label, extra }: Props) {
  const [fields, setFields] = useState<Fields>(() => fromRecord(record, people, valuationDate));
  const [errors, setErrors] = useState<Errors>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const set = <K extends keyof Fields>(k: K, v: Fields[K]) => setFields((f) => ({ ...f, [k]: v }));
  const text = (k: keyof Fields) => (e: { target: { value: string } }) => set(k, e.target.value as never);
  const box = (id: string, k: keyof Fields & ErrorKey, lab: string, hint?: string, type?: string) => (
    <Field id={id} label={lab} error={errors[k]} hint={hint}>
      <Input id={id} type={type} inputMode={type ? undefined : 'decimal'} value={fields[k] as string} onChange={text(k)} {...invalid(id, errors[k])} />
    </Field>
  );
  const joint = fields.owner === JOINT;
  const setPeriod = (i: number, k: 'from' | 'to', v: string) => set('periods', fields.periods.map((r, j) => (j === i ? { ...r, [k]: v } : r)));

  async function submit(e: FormEvent) {
    e.preventDefault();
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

  return (
    <InlineForm label={label} onSubmit={submit} onCancel={onDone} saving={saving} submitLabel={record ? 'Save changes' : 'Add property'} extra={extra}>
      <div className="grid gap-4 sm:grid-cols-2">
        {box('property-name', 'name', 'Name or address', undefined, 'text')}
        <Field id="property-use" label="Use" error={errors.propertyUse} hint="Buy-to-let and holiday lets have rental income; add it under Income.">
          <NativeSelect id="property-use" value={fields.propertyUse} onChange={text('propertyUse')}>
            {PROPERTY_USES.map((u) => <option key={u} value={u}>{PROPERTY_USE_LABELS[u]}</option>)}
          </NativeSelect>
        </Field>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        {box('property-value', 'value', 'Value (£)', 'Used as the value at the start of the first tax year.')}
        {box('property-as-at', 'valueAsAt', 'As at', undefined, 'date')}
        {box('property-growth', 'growthRate', 'Growth (% a year, optional)', 'Blank: the property growth setting.')}
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Field id="property-owner" label="Owner" error={errors.owners} hint="Rent is split by the owners’ shares and taxed on each.">
          <NativeSelect id="property-owner" value={fields.owner} onChange={text('owner')} {...invalid('property-owner', errors.owners)}>
            <option value="">Choose…</option>
            {people.map((p) => <option key={p.id} value={p.id}>{fullName(p)}</option>)}
            {people.length >= 2 && <option value={JOINT}>Joint: {fullName(people[0])} and {fullName(people[1])}</option>}
          </NativeSelect>
        </Field>
        {joint && (
          <Field id="property-tenancy" label="Held as" error={errors.jointTenancy} hint="Joint tenants own equal shares, and a share passes to the other owner on death.">
            <NativeSelect id="property-tenancy" value={fields.tenancy} onChange={text('tenancy')}>
              <option value="in_common">Tenants in common</option>
              <option value="joint">Joint tenants</option>
            </NativeSelect>
          </Field>
        )}
        {joint && fields.tenancy === 'in_common' && box('property-share', 'firstShare', `${fullName(people[0])}’s share (%)`, `${fullName(people[1])} owns the rest.`)}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {box('property-price', 'purchasePrice', 'Purchase price (£, optional)', 'Needed to work out the gain on a sale. For an inherited property, its value then.')}
        {box('property-bought', 'purchaseDate', 'Purchase date (optional)', undefined, 'date')}
        {box('property-costs', 'purchaseCosts', 'Purchase costs (£, optional)', 'Stamp duty, legal and survey fees.')}
        {box('property-improvements', 'capitalImprovements', 'Capital improvements (£, optional)', 'Extensions and other improvements, not repairs. Part of the base cost.')}
      </div>

      <fieldset className="space-y-2" aria-describedby="property-periods-hint">
        <legend className="text-sm font-medium text-ink">Lived in as the main home (optional)</legend>
        <p id="property-periods-hint" className="text-xs text-ink-muted">
          For private residence relief on a sale. Leave empty for a main residence lived in throughout. Add any time HMRC treats as lived in
          (working abroad, up to 4 years working elsewhere in the UK, up to 3 years for any reason). The last 9 months always count.
        </p>
        {fields.periods.map((r, i) => (
          <div key={i} className="grid items-end gap-4 sm:grid-cols-[1fr_1fr_auto]">
            <Field id={`property-period-from-${i}`} label={`Period ${i + 1}: from`}>
              <Input id={`property-period-from-${i}`} type="date" value={r.from} onChange={(e) => setPeriod(i, 'from', e.target.value)} />
            </Field>
            <Field id={`property-period-to-${i}`} label={`Period ${i + 1}: to`} hint="Blank: to the sale.">
              <Input id={`property-period-to-${i}`} type="date" value={r.to} onChange={(e) => setPeriod(i, 'to', e.target.value)} />
            </Field>
            <Button type="button" size="sm" variant="secondary" onClick={() => set('periods', fields.periods.filter((_, j) => j !== i))} aria-label={`Remove period ${i + 1}`}>Remove</Button>
          </div>
        ))}
        <Button type="button" size="sm" variant="secondary" onClick={() => set('periods', [...fields.periods, { from: '', to: '' }])}>Add a period</Button>
        {errors.residencePeriods && <p role="alert" className="text-sm text-danger">{errors.residencePeriods}</p>}
      </fieldset>

      {fields.propertyUse !== 'main_residence' && (
        <div className="grid gap-4 sm:grid-cols-3">
          {box(
            'property-interest', 'annualFinanceCosts', 'Mortgage interest a year (£, optional)',
            fields.propertyUse === 'commercial' || fields.propertyUse === 'land'
              ? 'Interest only, not repayments. Taken off the rent as an expense. Mortgages themselves come with liabilities (Phase 4).'
              : 'Interest only, not repayments. On a let home it isn’t taken off the rent: it gives a basic rate tax reduction (Section 24). Mortgages themselves come with liabilities (Phase 4).',
          )}
        </div>
      )}

      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </InlineForm>
  );
}
