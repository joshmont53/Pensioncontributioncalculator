import { useEffect, useRef, useState, type FormEvent } from 'react';
import { CASH_ACCOUNT_TYPES, CashAccountSaveSchema, type CashAccount, type CashAccountSave, type CashAccountType, type Person } from '@calc/core/cashflow';
import { ChoiceField, PanelSection } from '../../kit';
import { CASH_TYPE_PILLS } from '../assetList';
import { toRepositoryError } from '../data/errors';
import { fieldErrors } from '../formHelpers';
import { parseMoney, parsePercent, percentInput } from '../incomes';
import { JOINT, OwnershipFields } from './OwnershipFields';
import { PanelInput, type BoxKind } from './panelFields';
import { ScenarioPlanSwitch, type ScenarioPlanTarget } from './ScenarioPlanSwitch';

type Tax = 'taxable' | 'isa' | 'pb';
const TAX_PILLS: { value: Tax; label: string }[] = [{ value: 'taxable', label: 'Taxable' }, { value: 'isa', label: 'Cash ISA' }, { value: 'pb', label: 'Tax-free (Premium Bonds)' }];
const TAX_HINT: Record<Tax, string> = {
  taxable: 'Interest is taxed as savings income.',
  isa: 'A cash ISA’s interest is tax-free.',
  pb: 'Prizes are tax-free; enter the prize rate as the interest.',
};

type Fields = {
  name: string;
  accountType: CashAccountType;
  /** Premium Bonds (FAT-107): tax-free prizes, the prize rate as interest; one owner. */
  tax: Tax;
  balance: string;
  valueAsAt: string;
  interestRate: string;
  /** A person's id, or JOINT for the first two clients. */
  owner: string;
  /** The first client's share of a joint account, %. */
  firstShare: string;
  /** A new plan in the open scenario (FAT-172): no balance of its own, its money comes from transfers. */
  scenarioPlan: boolean;
  /** Keep at least this much here (FAT-113): blank for none. */
  keepAtLeast: string;
  /** A fixed term's end (FAT-113): held back from a shortfall until then. */
  endDate: string;
};
/** A new account's starting fields, from the Add asset page's product (FAT-188). */
export type CashAccountPreset = Partial<Fields>;
type ErrorKey = keyof CashAccountSave | 'firstShare';
type Errors = Partial<Record<ErrorKey, string>>;

function fromRecord(a: CashAccount | undefined, people: Person[], valuationDate: string): Fields {
  const joint = (a?.owners.length ?? 0) > 1;
  const first = joint ? a!.owners.find((o) => o.personId === people[0]?.id) : undefined;
  return {
    name: a?.name ?? '',
    accountType: a?.accountType ?? 'easy_access',
    tax: a?.isPremiumBonds ? 'pb' : a?.isCashIsa ? 'isa' : 'taxable',
    balance: a ? String(a.balance) : '',
    valueAsAt: a?.valueAsAt ?? valuationDate,
    interestRate: percentInput(a?.interestRate ?? null),
    owner: joint ? JOINT : a?.owners[0]?.personId ?? (people.length === 1 ? people[0].id : ''),
    firstShare: first ? percentInput(first.share) : '50',
    scenarioPlan: a?.scenarioId != null,
    keepAtLeast: a?.keepAtLeast != null ? String(a.keepAtLeast) : '',
    endDate: a?.endDate ?? '',
  };
}

/** Form values → what is saved. A blank interest rate uses the cash interest setting. A scenario's new account is saved at nil, with that scenario. */
function toSave(f: Fields, people: Person[], caseId: string, clientId: string, scenarioId: string | null): CashAccountSave {
  const share = parsePercent(f.firstShare);
  const owners = f.owner === JOINT
    ? [{ personId: people[0].id, share: share as number }, { personId: people[1].id, share: 1 - (share as number) }]
    : f.owner ? [{ personId: f.owner, share: 1 }] : [];
  return {
    caseId, clientId,
    name: f.name,
    accountType: f.accountType,
    balance: scenarioId != null ? 0 : (parseMoney(f.balance) as number),
    valueAsAt: f.valueAsAt,
    interestRate: parsePercent(f.interestRate) ?? null,
    isCashIsa: f.tax === 'isa',
    isPremiumBonds: f.tax === 'pb',
    keepAtLeast: f.keepAtLeast.trim() ? (parseMoney(f.keepAtLeast) as number) : null,
    endDate: f.accountType === 'fixed_term' && f.endDate ? f.endDate : null,
    owners,
    scenarioId,
  };
}

interface Props {
  /** The record panel's (or the Add asset page's) Save submits this form. */
  formId: string;
  caseId: string;
  clientId: string;
  valuationDate: string;
  /** Clients who can own it; a joint account is between the first two. */
  people: Person[];
  record?: CashAccount;
  onSave: (values: CashAccountSave) => Promise<void>;
  onDone: () => void;
  /** Names the form, e.g. "Edit Halifax". */
  label: string;
  /** The open scenario: an account added can be new in it. */
  scenario?: ScenarioPlanTarget | null;
  /** A new account's starting fields. */
  preset?: CashAccountPreset;
  /** Told the values as they're typed, unchecked (the Add asset page's live preview). */
  onChange?: (values: CashAccountSave) => void;
}

/** Add or edit a cash account (FAT-73; as the FactAssets board from FAT-188). Same rules as the asset tables. */
export function CashAccountForm({ formId, caseId, clientId, valuationDate, people, record, onSave, onDone, label, scenario = null, preset, onChange }: Props) {
  const [fields, setFields] = useState<Fields>(() => ({ ...fromRecord(record, people, valuationDate), ...(record ? {} : preset) }));
  const [errors, setErrors] = useState<Errors>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const changed = useRef(onChange);
  changed.current = onChange;
  useEffect(() => {
    if (!changed.current) return;
    const scenarioId = record ? record.scenarioId : fields.scenarioPlan && scenario ? scenario.id : null;
    changed.current(toSave(fields, people, caseId, clientId, scenarioId));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fields]);

  const set = <K extends keyof Fields>(k: K, v: Fields[K]) => setFields((f) => ({ ...f, [k]: v }));
  const input = (id: string, k: keyof Fields & ErrorKey, lab: string, kind: BoxKind, opts: { optional?: boolean; hint?: string; placeholder?: string } = {}) => (
    <PanelInput id={id} label={lab} kind={kind} value={fields[k] as string} onChange={(v) => set(k, v as never)} error={errors[k]} {...opts} />
  );
  const isa = fields.tax === 'isa';
  const pb = fields.tax === 'pb';
  const single = isa || pb;
  const joint = fields.owner === JOINT && !single;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    const errs: Errors = {};
    const share = parsePercent(fields.firstShare);
    if (joint && (share == null || Number.isNaN(share) || share <= 0 || share >= 1)) errs.firstShare = 'Enter a share between 0% and 100%';
    const scenarioId = record ? record.scenarioId : fields.scenarioPlan && scenario ? scenario.id : null;
    const values = toSave({ ...fields, firstShare: errs.firstShare ? '50' : fields.firstShare }, people, caseId, clientId, scenarioId);
    const parsed = CashAccountSaveSchema.safeParse(values);
    Object.assign(errs, parsed.success ? {} : fieldErrors<ErrorKey>(parsed.error.issues));
    if (!fields.owner) errs.owners = 'Choose who owns it';
    else if (isa && fields.owner === JOINT) errs.owners = 'A cash ISA has one owner';
    else if (pb && fields.owner === JOINT) errs.owners = 'Premium Bonds have one owner';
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
    <form id={formId} aria-label={label} noValidate onSubmit={submit}>
      <PanelSection title="The account">
        <div className="grid gap-3.5 sm:grid-cols-2">
          {input('cash-name', 'name', 'Name', 'text')}
          <div className="sm:col-span-2">
            <ChoiceField id="cash-type" label="Account type" options={CASH_ACCOUNT_TYPES.map((t) => ({ value: t, label: CASH_TYPE_PILLS[t] }))} value={fields.accountType} onChange={(v: CashAccountType) => set('accountType', v)} error={errors.accountType} />
          </div>
          <div className="sm:col-span-2">
            <ChoiceField
              id="cash-tax" label="Tax" options={TAX_PILLS} value={fields.tax}
              onChange={(v: Tax) => setFields((f) => ({ ...f, tax: v, owner: v !== 'taxable' && f.owner === JOINT ? '' : f.owner }))}
              error={errors.isCashIsa ?? errors.isPremiumBonds} hint={TAX_HINT[fields.tax]}
            />
          </div>
          {!fields.scenarioPlan && input('cash-balance', 'balance', 'Balance', 'money', { hint: 'Used as the balance at the start of the first tax year.' })}
          {!fields.scenarioPlan && input('cash-as-at', 'valueAsAt', 'As at', 'date')}
          {fields.accountType === 'fixed_term' && input('cash-end-date', 'endDate', 'Term ends', 'date', { optional: true, hint: 'Held back from a shortfall until then.' })}
          {input('cash-rate', 'interestRate', 'Interest a year', 'pct', { optional: true, hint: pb ? 'The prize rate. Blank: the cash interest setting.' : 'Gross (AER). Blank: the cash interest setting.' })}
        </div>
      </PanelSection>

      <PanelSection title="Ownership">
        <OwnershipFields
          idPrefix="cash" people={people} owner={fields.owner} onOwner={(v) => set('owner', v)} allowJoint={!single}
          share={fields.firstShare} onShare={(v) => set('firstShare', v)} errors={errors}
          hint={isa ? 'A cash ISA has one owner.' : pb ? 'Premium Bonds have one owner.' : 'The interest is split by the owners’ shares and taxed on each.'}
        />
      </PanelSection>

      <PanelSection title="Reserve">
        <div className="grid gap-3.5 sm:grid-cols-2">
          {input('cash-keep', 'keepAtLeast', 'Keep at least this much here', 'money', { optional: true, hint: 'The floor the shortfall draw order won’t go below.' })}
        </div>
      </PanelSection>

      {scenario && (!record || fields.scenarioPlan) && (
        <PanelSection title="Scenario" more forceOpen={!record && Boolean(preset?.scenarioPlan)}>
          <ScenarioPlanSwitch id="cash-scenario-plan" scenario={scenario} checked={fields.scenarioPlan} onChange={(v) => set('scenarioPlan', v)} readOnly={Boolean(record)} />
        </PanelSection>
      )}

      {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
    </form>
  );
}
