import { useState, type FormEvent, type ReactNode } from 'react';
import { CASH_ACCOUNT_TYPES, CashAccountSaveSchema, type CashAccount, type CashAccountSave, type CashAccountType, type Person } from '@calc/core/cashflow';
import { Field, InlineForm, Input, NativeSelect } from '../../kit';
import { CASH_ACCOUNT_TYPE_LABELS } from '../cashAccounts';
import { fullName } from '../clients';
import { toRepositoryError } from '../data/errors';
import { fieldErrors, invalid } from '../formHelpers';
import { parseMoney, parsePercent, percentInput } from '../incomes';
import { ScenarioPlanSwitch, type ScenarioPlanTarget } from './ScenarioPlanSwitch';

const JOINT = 'joint';

type Fields = {
  name: string;
  accountType: CashAccountType;
  tax: 'taxable' | 'isa';
  balance: string;
  valueAsAt: string;
  interestRate: string;
  /** A person's id, or JOINT for the first two clients. */
  owner: string;
  /** The first client's share of a joint account, %. */
  firstShare: string;
  /** A new plan in the open scenario (FAT-172): no balance of its own, its money comes from transfers. */
  scenarioPlan: boolean;
};
type ErrorKey = keyof CashAccountSave | 'firstShare';
type Errors = Partial<Record<ErrorKey, string>>;

function fromRecord(a: CashAccount | undefined, people: Person[], valuationDate: string): Fields {
  const joint = (a?.owners.length ?? 0) > 1;
  const first = joint ? a!.owners.find((o) => o.personId === people[0]?.id) : undefined;
  return {
    name: a?.name ?? '',
    accountType: a?.accountType ?? 'easy_access',
    tax: a?.isCashIsa ? 'isa' : 'taxable',
    balance: a ? String(a.balance) : '',
    valueAsAt: a?.valueAsAt ?? valuationDate,
    interestRate: percentInput(a?.interestRate ?? null),
    owner: joint ? JOINT : a?.owners[0]?.personId ?? (people.length === 1 ? people[0].id : ''),
    firstShare: first ? percentInput(first.share) : '50',
    scenarioPlan: a?.scenarioId != null,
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
    owners,
    scenarioId,
  };
}

interface Props {
  caseId: string;
  clientId: string;
  valuationDate: string;
  /** Clients who can own it; a joint account is between the first two. */
  people: Person[];
  record?: CashAccount;
  onSave: (values: CashAccountSave) => Promise<void>;
  onDone: () => void;
  label: string;
  extra?: ReactNode;
  /** The open scenario: an account added can be new in it. */
  scenario?: ScenarioPlanTarget | null;
}

/** Add or edit a cash account, in place in the Assets section (FAT-73). Same rules as the asset tables. */
export function CashAccountForm({ caseId, clientId, valuationDate, people, record, onSave, onDone, label, extra, scenario = null }: Props) {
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

  async function submit(e: FormEvent) {
    e.preventDefault();
    const errs: Errors = {};
    const share = parsePercent(fields.firstShare);
    if (joint && (share == null || Number.isNaN(share) || share <= 0 || share >= 1)) errs.firstShare = 'Enter a share between 0% and 100%';
    const scenarioId = record ? record.scenarioId : fields.scenarioPlan && scenario ? scenario.id : null;
    const values = toSave({ ...fields, firstShare: errs.firstShare ? '50' : fields.firstShare }, people, caseId, clientId, scenarioId);
    const parsed = CashAccountSaveSchema.safeParse(values);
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
    <InlineForm label={label} onSubmit={submit} onCancel={onDone} saving={saving} submitLabel={record ? 'Save changes' : 'Add account'} extra={extra}>
      <div className="grid gap-4 sm:grid-cols-3">
        {box('cash-name', 'name', 'Provider or account name', undefined, 'text')}
        <Field id="cash-type" label="Account type" error={errors.accountType}>
          <NativeSelect id="cash-type" value={fields.accountType} onChange={text('accountType')}>
            {CASH_ACCOUNT_TYPES.map((t) => <option key={t} value={t}>{CASH_ACCOUNT_TYPE_LABELS[t]}</option>)}
          </NativeSelect>
        </Field>
        <Field id="cash-tax" label="Interest" error={errors.isCashIsa} hint="A cash ISA’s interest is tax-free; other interest is taxed as savings income.">
          <NativeSelect id="cash-tax" value={fields.tax} onChange={text('tax')}>
            <option value="taxable">Taxable</option>
            <option value="isa">Cash ISA (tax-free)</option>
          </NativeSelect>
        </Field>
      </div>

      {scenario && (!record || fields.scenarioPlan) && (
        <ScenarioPlanSwitch id="cash-scenario-plan" scenario={scenario} checked={fields.scenarioPlan} onChange={(v) => set('scenarioPlan', v)} readOnly={Boolean(record)} />
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        {!fields.scenarioPlan && box('cash-balance', 'balance', 'Balance (£)', 'Used as the balance at the start of the first tax year.')}
        {!fields.scenarioPlan && box('cash-as-at', 'valueAsAt', 'As at', undefined, 'date')}
        {box('cash-rate', 'interestRate', 'Interest (% a year, optional)', 'Gross (AER). Blank: the cash interest setting.')}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="cash-owner" label="Owner" error={errors.owners} hint={fields.tax === 'isa' ? 'A cash ISA has one owner.' : 'The interest is split by the owners’ shares and taxed on each.'}>
          <NativeSelect id="cash-owner" value={fields.owner} onChange={text('owner')} {...invalid('cash-owner', errors.owners)}>
            <option value="">Choose…</option>
            {people.map((p) => <option key={p.id} value={p.id}>{fullName(p)}</option>)}
            {people.length >= 2 && <option value={JOINT}>Joint: {fullName(people[0])} and {fullName(people[1])}</option>}
          </NativeSelect>
        </Field>
        {joint && box('cash-share', 'firstShare', `${fullName(people[0])}’s share (%)`, `${fullName(people[1])} owns the rest. Usually 50%.`)}
      </div>

      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </InlineForm>
  );
}
