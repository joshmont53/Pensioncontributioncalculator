import { useState, type FormEvent, type ReactNode } from 'react';
import { INCOME_TREATMENTS, INVESTMENT_WRAPPER_LABELS, INVESTMENT_WRAPPERS, InvestmentSaveSchema, hasNoBaseCost, isOneOwnerWrapper, isTaxFreeWrapper, isVentureWrapper, type IncomeTreatment, type Investment, type InvestmentSave, type InvestmentWrapper, type Person, type VentureSettings } from '@calc/core/cashflow';
import { Field, InlineForm, Input, NativeSelect } from '../../kit';
import { fullName } from '../clients';
import { toRepositoryError } from '../data/errors';
import { fieldErrors, invalid } from '../formHelpers';
import { parseMoney, parsePercent, percentInput } from '../incomes';
import { INCOME_TREATMENT_LABELS, ventureTermsText } from '../investments';
import { ScenarioPlanSwitch, type ScenarioPlanTarget } from './ScenarioPlanSwitch';

const JOINT = 'joint';

type Fields = {
  wrapper: InvestmentWrapper;
  name: string;
  value: string;
  valueAsAt: string;
  baseCost: string;
  growthRate: string;
  annualCharge: string;
  yieldRate: string;
  incomeTreatment: IncomeTreatment;
  /** A person's id, or JOINT for the first two clients. */
  owner: string;
  /** The first client's share when joint, %. */
  firstShare: string;
  /** A new plan in the open scenario (FAT-172): no value or base cost of its own, its money comes from transfers. */
  scenarioPlan: boolean;
};
type ErrorKey = keyof InvestmentSave | 'firstShare';
type Errors = Partial<Record<ErrorKey, string>>;

const moneyText = (n: number | null | undefined) => (n == null ? '' : String(n));

function fromRecord(i: Investment | undefined, people: Person[], valuationDate: string): Fields {
  const joint = (i?.owners.length ?? 0) > 1;
  const first = joint ? i!.owners.find((o) => o.personId === people[0]?.id) : undefined;
  return {
    wrapper: i?.wrapper ?? 'gia',
    name: i?.name ?? '',
    value: moneyText(i?.value),
    valueAsAt: i?.valueAsAt ?? valuationDate,
    baseCost: i && hasNoBaseCost(i.wrapper) ? '' : moneyText(i?.baseCost),
    growthRate: percentInput(i?.growthRate ?? null),
    annualCharge: percentInput(i?.annualCharge ?? null),
    yieldRate: i && i.yieldRate > 0 ? percentInput(i.yieldRate) : '',
    incomeTreatment: i?.incomeTreatment ?? 'reinvest',
    owner: joint ? JOINT : i?.owners[0]?.personId ?? (people.length === 1 ? people[0].id : ''),
    firstShare: first ? percentInput(first.share) : '50',
    scenarioPlan: i?.scenarioId != null,
  };
}

/**
 * Form values → what is saved. Blank growth uses the investment return setting; blank charges and yield are none. A
 * scenario's new account is saved at nil, with that scenario.
 */
function toSave(f: Fields, people: Person[], caseId: string, clientId: string, notes: string | null, scenarioId: string | null): InvestmentSave {
  const nil = scenarioId != null;
  // an ISA, Lifetime ISA, VCT, EIS or SEIS holding: one owner, no base cost (a venture holding's subscriptions carry it)
  const joint = f.owner === JOINT && !isOneOwnerWrapper(f.wrapper);
  const share = parsePercent(f.firstShare) as number;
  const owners = joint
    ? [{ personId: people[0].id, share }, { personId: people[1].id, share: 1 - share }]
    : f.owner && f.owner !== JOINT ? [{ personId: f.owner, share: 1 }] : [];
  return {
    caseId, clientId,
    name: f.name,
    wrapper: f.wrapper,
    value: nil ? 0 : (parseMoney(f.value) as number),
    valueAsAt: f.valueAsAt,
    baseCost: hasNoBaseCost(f.wrapper) ? undefined : nil ? 0 : (parseMoney(f.baseCost) as number),
    growthRate: parsePercent(f.growthRate) ?? null,
    annualCharge: parsePercent(f.annualCharge) ?? null,
    yieldRate: parsePercent(f.yieldRate) ?? 0,
    incomeTreatment: f.incomeTreatment,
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
  record?: Investment;
  onSave: (values: InvestmentSave) => Promise<void>;
  onDone: () => void;
  label: string;
  extra?: ReactNode;
  /** The VCT, EIS and SEIS terms in the case's first year (FAT-98), for the note. */
  venture?: VentureSettings;
  /** The open scenario: an account added can be new in it. */
  scenario?: ScenarioPlanTarget | null;
}

/**
 * Add or edit a general investment account (FAT-89) or a stocks and shares ISA (FAT-167), in place in the Assets section.
 * Same rules as the asset tables. The account type can't be changed once saved.
 */
export function InvestmentForm({ caseId, clientId, valuationDate, people, record, onSave, onDone, label, extra, venture, scenario = null }: Props) {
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
  const isa = isTaxFreeWrapper(fields.wrapper);
  const scheme = isVentureWrapper(fields.wrapper) ? fields.wrapper : null;
  const oneOwner = isOneOwnerWrapper(fields.wrapper);
  const joint = fields.owner === JOINT && !oneOwner;
  const oneOwnerText = isa ? 'An ISA has one owner' : 'This account has one owner';

  async function submit(e: FormEvent) {
    e.preventDefault();
    const errs: Errors = {};
    const share = parsePercent(fields.firstShare);
    if (joint && (share == null || Number.isNaN(share) || share <= 0 || share >= 1)) errs.firstShare = 'Enter a share between 0% and 100%';
    const scenarioId = record ? record.scenarioId : fields.scenarioPlan && scenario ? scenario.id : null;
    const values = toSave({ ...fields, firstShare: errs.firstShare ? '50' : fields.firstShare }, people, caseId, clientId, record?.notes ?? null, scenarioId);
    const parsed = InvestmentSaveSchema.safeParse(values);
    Object.assign(errs, parsed.success ? {} : fieldErrors<ErrorKey>(parsed.error.issues));
    if (!fields.owner) errs.owners = 'Choose who owns it';
    else if (oneOwner && fields.owner === JOINT) errs.owners = oneOwnerText;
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

  // a scenario can't create a VCT, EIS or SEIS holding: their shares can't be transferred
  const wrappers = fields.scenarioPlan && !record ? INVESTMENT_WRAPPERS.filter((w) => !isVentureWrapper(w)) : INVESTMENT_WRAPPERS;
  const setScenarioPlan = (v: boolean) => setFields((f) => ({ ...f, scenarioPlan: v, wrapper: v && isVentureWrapper(f.wrapper) ? 'gia' : f.wrapper }));

  return (
    <InlineForm label={label} onSubmit={submit} onCancel={onDone} saving={saving} submitLabel={record ? 'Save changes' : 'Add investment'} extra={extra}>
      {scenario && (!record || fields.scenarioPlan) && (
        <ScenarioPlanSwitch id="investment-scenario-plan" scenario={scenario} checked={fields.scenarioPlan} onChange={setScenarioPlan} readOnly={Boolean(record)} />
      )}
      <div className="grid gap-4 sm:grid-cols-3">
        <Field id="investment-wrapper" label="Account type" error={errors.wrapper} hint={record ? 'Can’t be changed once saved.' : scheme ? (venture ? ventureTermsText(scheme, venture) : undefined) : fields.wrapper === 'lisa' ? 'Tax-free, with a government bonus on payments in (add them under Contributions). Some withdrawals are charged: see the sale form.' : isa ? 'Tax-free: no tax on the income, no capital gain on sales.' : undefined}>
          <NativeSelect id="investment-wrapper" value={fields.wrapper} disabled={!!record} onChange={(e) => set('wrapper', e.target.value as InvestmentWrapper)}>
            {wrappers.map((w) => <option key={w} value={w}>{INVESTMENT_WRAPPER_LABELS[w]}</option>)}
          </NativeSelect>
        </Field>
        {box('investment-name', 'name', 'Provider or account name', undefined, 'text')}
        <Field id="investment-owner" label="Owner" error={errors.owners} hint={oneOwner ? `${oneOwnerText}.` : 'Income, sales and gains are split by the owners’ shares.'}>
          <NativeSelect id="investment-owner" value={fields.owner} onChange={text('owner')} {...invalid('investment-owner', errors.owners)}>
            <option value="">Choose…</option>
            {people.map((p) => <option key={p.id} value={p.id}>{fullName(p)}</option>)}
            {people.length >= 2 && !oneOwner && <option value={JOINT}>Joint: {fullName(people[0])} and {fullName(people[1])}</option>}
          </NativeSelect>
        </Field>
      </div>
      {joint && (
        <div className="grid gap-4 sm:grid-cols-3">
          {box('investment-share', 'firstShare', `${fullName(people[0])}’s share (%)`, `${fullName(people[1])} owns the rest.`)}
        </div>
      )}

      {!fields.scenarioPlan && <div className="grid gap-4 sm:grid-cols-3">
        {box('investment-value', 'value', 'Value (£)', 'Used as the value at the start of the first tax year.')}
        {box('investment-as-at', 'valueAsAt', 'As at', undefined, 'date')}
        {!hasNoBaseCost(fields.wrapper) && box('investment-cost', 'baseCost', 'Base cost (£)', 'What the holdings cost, as the pooled cost on the valuation date: for capital gains tax on sales.')}
      </div>}

      <div className="grid gap-4 sm:grid-cols-3">
        {box('investment-growth', 'growthRate', 'Growth (% a year, optional)', 'A total return, the yield included. Blank: the investment return setting.')}
        {box('investment-charge', 'annualCharge', 'Charges (% a year, optional)', 'Platform and fund charges, on the value after growth.')}
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        {box('investment-yield', 'yieldRate', 'Yield (% a year, optional)', isa ? 'Part of the growth; tax-free in an ISA.' : scheme === 'vct' ? 'Part of the growth; VCT dividends are tax-free.' : 'Part of the growth, taxed as dividends.')}
        <Field id="investment-income" label="Income" error={errors.incomeTreatment} hint={isa ? 'Reinvested income stays in the ISA.' : scheme ? 'Reinvested income stays in the holding.' : 'Reinvested income still counts as income, and adds to the base cost.'}>
          <NativeSelect id="investment-income" value={fields.incomeTreatment} onChange={text('incomeTreatment')}>
            {INCOME_TREATMENTS.map((t) => <option key={t} value={t}>{INCOME_TREATMENT_LABELS[t]}</option>)}
          </NativeSelect>
        </Field>
      </div>

      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </InlineForm>
  );
}
