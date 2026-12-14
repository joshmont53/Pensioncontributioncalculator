import { useEffect, useRef, useState, type FormEvent } from 'react';
import { DEFAULT_RISK_LEVEL, INCOME_TREATMENTS, INVESTMENT_WRAPPERS, InvestmentSaveSchema, hasNoBaseCost, isOneOwnerWrapper, isTaxFreeWrapper, isVentureWrapper, type IncomeTreatment, type Investment, type InvestmentSave, type InvestmentWrapper, type Person, type VentureSettings } from '@calc/core/cashflow';
import { ChoiceField, PanelSection } from '../../kit';
import { WRAPPER_PILLS, INCOME_PILLS } from '../assetList';
import { toRepositoryError } from '../data/errors';
import { fieldErrors } from '../formHelpers';
import { parseMoney, parsePercent, percentInput } from '../incomes';
import { ventureTermsText } from '../investments';
import { aboveAttitudeNote, RISK_PILLS, riskHint, riskPlaceholder, type RiskTerms } from '../riskLevels';
import { JOINT, OwnershipFields } from './OwnershipFields';
import { PanelInput, type BoxKind } from './panelFields';
import { ScenarioPlanSwitch, type ScenarioPlanTarget } from './ScenarioPlanSwitch';

/** The Income pills, as the FactAssets board. */

type Fields = {
  wrapper: InvestmentWrapper;
  name: string;
  value: string;
  valueAsAt: string;
  baseCost: string;
  /** 1 to 7 (FAT-171). */
  riskLevel: string;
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
/** A new account's starting fields, from the Add asset page's product (FAT-188). */
export type InvestmentPreset = Partial<Fields>;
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
    riskLevel: String(i?.riskLevel ?? DEFAULT_RISK_LEVEL),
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
 * Form values → what is saved. Blank growth uses the risk level's rate (FAT-171); blank charges and yield are none. A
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
    riskLevel: Number(f.riskLevel),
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
  /** The record panel's (or the Add asset page's) Save submits this form. */
  formId: string;
  caseId: string;
  clientId: string;
  valuationDate: string;
  /** Clients who can own it; joint ownership is between the first two. */
  people: Person[];
  record?: Investment;
  onSave: (values: InvestmentSave) => Promise<void>;
  onDone: () => void;
  label: string;
  /** The VCT, EIS and SEIS terms in the case's first year (FAT-98), for the note. */
  venture?: VentureSettings;
  /** The open scenario: an account added can be new in it. */
  scenario?: ScenarioPlanTarget | null;
  /** Each risk level's rate and each client's attitude to risk (FAT-171). */
  risk?: RiskTerms;
  /** A new account's starting fields. */
  preset?: InvestmentPreset;
  /** Told the values as they're typed, unchecked (the Add asset page's live preview). */
  onChange?: (values: InvestmentSave) => void;
}

/**
 * Add or edit a general investment account (FAT-89), an ISA (FAT-167), a Lifetime ISA (FAT-97) or a VCT, EIS or SEIS
 * holding (FAT-98), as the FactAssets board (FAT-188). Same rules as the asset tables. The account type can't be changed
 * once saved.
 */
export function InvestmentForm({ formId, caseId, clientId, valuationDate, people, record, onSave, onDone, label, venture, scenario = null, risk, preset, onChange }: Props) {
  const [fields, setFields] = useState<Fields>(() => ({ ...fromRecord(record, people, valuationDate), ...(record ? {} : preset) }));
  const [errors, setErrors] = useState<Errors>({});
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
  const input = (id: string, k: keyof Fields & ErrorKey, lab: string, kind: BoxKind, opts: { optional?: boolean; hint?: string; placeholder?: string } = {}) => (
    <PanelInput id={id} label={lab} kind={kind} value={fields[k] as string} onChange={(v) => set(k, v as never)} error={errors[k]} {...opts} />
  );
  const isa = isTaxFreeWrapper(fields.wrapper);
  const scheme = isVentureWrapper(fields.wrapper) ? fields.wrapper : null;
  const oneOwner = isOneOwnerWrapper(fields.wrapper);
  const joint = fields.owner === JOINT && !oneOwner;
  const oneOwnerText = isa ? 'An ISA has one owner' : 'This account has one owner';
  const ownerIds = joint ? people.slice(0, 2).map((p) => p.id) : fields.owner && fields.owner !== JOINT ? [fields.owner] : [];
  const aboveNote = aboveAttitudeNote(Number(fields.riskLevel), ownerIds, risk, people);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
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
  const setWrapper = (w: InvestmentWrapper) => setFields((f) => ({ ...f, wrapper: w, owner: isOneOwnerWrapper(w) && f.owner === JOINT ? '' : f.owner }));
  const typeHint = record ? 'The type can’t change once saved.' : scheme ? (venture ? ventureTermsText(scheme, venture) : undefined)
    : fields.wrapper === 'lisa' ? 'Tax-free, with a government bonus on payments in (add them under Contributions). Some withdrawals are charged: see the sale form.'
      : isa ? 'Tax-free: no tax on the income, no capital gain on sales.' : undefined;

  return (
    <form id={formId} aria-label={label} noValidate onSubmit={submit}>
      <PanelSection title="The account">
        <div className="grid gap-3.5 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <ChoiceField
              id="investment-wrapper" label="Account type" error={errors.wrapper} hint={typeHint}
              options={wrappers.map((w) => ({ value: w, label: WRAPPER_PILLS[w], disabled: Boolean(record) && w !== fields.wrapper }))}
              value={fields.wrapper} onChange={setWrapper}
            />
          </div>
          {input('investment-name', 'name', 'Name', 'text')}
          {!fields.scenarioPlan && (
            <>
              {input('investment-value', 'value', 'Value', 'money', { hint: 'Used as the value at the start of the first tax year.' })}
              {input('investment-as-at', 'valueAsAt', 'Valued at', 'date')}
              {!hasNoBaseCost(fields.wrapper) && input('investment-cost', 'baseCost', 'Base cost', 'money', { hint: 'For capital gains tax: what the holdings cost, as the pooled cost on the valuation date.' })}
            </>
          )}
        </div>
      </PanelSection>

      <PanelSection title="Growth, charges and income">
        <div className="grid gap-3.5 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <ChoiceField id="investment-risk" label="Risk level" options={RISK_PILLS} value={fields.riskLevel} onChange={(v) => set('riskLevel', v)} error={errors.riskLevel} hint={riskHint(Number(fields.riskLevel), risk, fields.growthRate.trim() !== '')} />
          </div>
          {input('investment-growth', 'growthRate', 'Growth a year', 'pct', { optional: true, placeholder: riskPlaceholder(Number(fields.riskLevel), risk, true), hint: 'A total return, the yield included.' })}
          {input('investment-charge', 'annualCharge', 'Annual charge', 'pct', { optional: true, hint: 'Platform and fund charges, on the value after growth.' })}
          {input('investment-yield', 'yieldRate', 'Income yield', 'pct', { optional: true, hint: isa ? 'Part of the growth; tax-free in an ISA.' : scheme === 'vct' ? 'Part of the growth; VCT dividends are tax-free.' : 'Part of the growth, taxed as dividends.' })}
          <div className="sm:col-span-2">
            <ChoiceField
              id="investment-income" label="Income" error={errors.incomeTreatment}
              hint={isa ? 'Reinvested income stays in the ISA.' : scheme ? 'Reinvested income stays in the holding.' : 'Reinvested income still counts as income, and adds to the base cost.'}
              options={INCOME_TREATMENTS.map((t) => ({ value: t, label: INCOME_PILLS[t] }))} value={fields.incomeTreatment} onChange={(v: IncomeTreatment) => set('incomeTreatment', v)}
            />
          </div>
          {aboveNote && <p className="rounded-lg bg-surface-muted px-2.5 py-2 text-[12.5px] leading-snug text-ink-2 sm:col-span-2">{aboveNote}</p>}
        </div>
      </PanelSection>

      <PanelSection title="Ownership">
        <OwnershipFields
          idPrefix="investment" people={people} owner={fields.owner} onOwner={(v) => set('owner', v)} allowJoint={!oneOwner}
          share={fields.firstShare} onShare={(v) => set('firstShare', v)} errors={errors}
          hint={oneOwner ? `${oneOwnerText}.` : 'Income, sales and gains are split by the owners’ shares.'}
        />
      </PanelSection>

      {scenario && (!record || fields.scenarioPlan) && (
        <PanelSection title="Scenario" more forceOpen={!record && Boolean(preset?.scenarioPlan)}>
          <ScenarioPlanSwitch id="investment-scenario-plan" scenario={scenario} checked={fields.scenarioPlan} onChange={setScenarioPlan} readOnly={Boolean(record)} />
        </PanelSection>
      )}

      {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
    </form>
  );
}
