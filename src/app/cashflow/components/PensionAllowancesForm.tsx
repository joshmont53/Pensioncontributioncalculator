import { useState, type FormEvent } from 'react';
import { PENSION_PROTECTIONS, PensionAllowancesSetSchema, type PensionAllowancesSet, type PensionProtection } from '@calc/core/cashflow';
import { Field, InlineForm, Input, NativeSelect } from '../../kit';
import { toRepositoryError } from '../data/errors';
import { fieldErrors, invalid } from '../formHelpers';
import { parseMoney } from '../incomes';
import { PROTECTION_LABELS, isCertificate, isIp, type AllowanceFields } from '../lumpSumAllowance';

type Fields = {
  lsaUsed: string; lsdbaUsed: string; pensionProtection: PensionProtection; protectedAmount: string; protectedLsa: string; protectedLsdba: string; mpaaTriggeredOn: string; smallPotsTaken: string;
};
type ErrorKey = keyof PensionAllowancesSet;

const num = (n: number | null | undefined) => (n == null || n === 0 ? '' : String(n));

interface Props {
  caseId: string;
  clientId: string;
  personId: string;
  name: string;
  profile?: AllowanceFields;
  onSave: (values: PensionAllowancesSet) => Promise<void>;
  onDone: () => void;
}

/**
 * A person's pension allowances, saved on their case profile: the Lump Sum Allowance and Lump Sum and Death Benefit
 * Allowance used before the case's first year, and any protection that raises them (FAT-69); and when the money
 * purchase annual allowance was triggered before then, if it was (FAT-70).
 */
export function PensionAllowancesForm({ caseId, clientId, personId, name, profile, onSave, onDone }: Props) {
  const [fields, setFields] = useState<Fields>({
    lsaUsed: num(profile?.lsaUsed), lsdbaUsed: num(profile?.lsdbaUsed), pensionProtection: profile?.pensionProtection ?? 'none',
    protectedAmount: num(profile?.protectedAmount), protectedLsa: num(profile?.protectedLsa), protectedLsdba: num(profile?.protectedLsdba),
    mpaaTriggeredOn: profile?.mpaaTriggeredOn ?? '',
    smallPotsTaken: String(profile?.smallPotsTaken ?? 0),
  });
  const [errors, setErrors] = useState<Partial<Record<ErrorKey, string>>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const p = fields.pensionProtection;
  const set = (k: keyof Fields) => (e: { target: { value: string } }) => setFields((f) => ({ ...f, [k]: e.target.value }));
  const money = (t: string) => parseMoney(t);
  /** Blank fails the schema's "Enter the …" check. */
  const required = (t: string) => parseMoney(t) ?? Number.NaN;
  const values: PensionAllowancesSet = {
    caseId, clientId, personId,
    lsaUsed: money(fields.lsaUsed) ?? 0,
    lsdbaUsed: money(fields.lsdbaUsed) ?? 0,
    pensionProtection: p,
    protectedAmount: isIp(p) ? required(fields.protectedAmount) : null,
    protectedLsa: isCertificate(p) ? required(fields.protectedLsa) : null,
    protectedLsdba: isCertificate(p) ? required(fields.protectedLsdba) : null,
    mpaaTriggeredOn: fields.mpaaTriggeredOn || null,
    smallPotsTaken: Number(fields.smallPotsTaken),
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    const parsed = PensionAllowancesSetSchema.safeParse(values);
    setErrors(parsed.success ? {} : fieldErrors<ErrorKey>(parsed.error.issues));
    if (!parsed.success) return;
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

  const box = (id: string, k: keyof Fields & ErrorKey, label: string, hint?: string) => (
    <Field id={id} label={label} error={errors[k]} hint={hint}>
      <Input id={id} inputMode="decimal" value={fields[k] as string} onChange={set(k)} {...invalid(id, errors[k])} />
    </Field>
  );

  return (
    <InlineForm label={`Pension allowances, ${name}`} onSubmit={submit} onCancel={onDone} saving={saving} submitLabel="Save allowances">
      <p className="text-sm text-ink-muted">
        Tax-free cash from every pension uses up both allowances. Anything over what’s left isn’t paid tax-free: on crystallising, the rest goes into drawdown; with an UFPLS, it’s taxed.
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        {box('lsa-used', 'lsaUsed', 'Lump Sum Allowance used (£)',
          'Before the case’s first year: tax-free lump sums since 6 April 2024, plus 25% of the lifetime allowance used before then (or the figure on a transitional tax-free amount certificate). Blank: none.')}
        {box('lsdba-used', 'lsdbaUsed', 'Lump Sum and Death Benefit Allowance used (£)',
          'The same, plus any serious ill-health lump sums (in full). Usually the same as the Lump Sum Allowance used. Blank: none.')}
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field id="lsa-protection" label="Protection" error={errors.pensionProtection} hint="A protection from the lifetime allowance era that raises the allowances.">
          <NativeSelect id="lsa-protection" value={p} onChange={set('pensionProtection')}>
            {PENSION_PROTECTIONS.map((x) => <option key={x} value={x}>{PROTECTION_LABELS[x]}</option>)}
          </NativeSelect>
        </Field>
        {isIp(p) && box('lsa-protected-amount', 'protectedAmount', 'Protected amount (£)', 'From the certificate. The allowances are a quarter of it and all of it, up to the caps.')}
        {isCertificate(p) && box('lsa-protected-lsa', 'protectedLsa', 'Lump Sum Allowance (£)', 'From the certificate.')}
        {isCertificate(p) && box('lsa-protected-lsdba', 'protectedLsdba', 'Lump Sum and Death Benefit Allowance (£)', 'From the certificate.')}
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field id="mpaa-triggered-on" label="MPAA triggered on (optional)" error={errors.mpaaTriggeredOn}
          hint="If they’ve already taken drawdown income or an UFPLS (since 6 April 2015), the date: the money purchase annual allowance then applies. Blank: not yet; the projection finds when their withdrawals trigger it.">
          <Input id="mpaa-triggered-on" type="date" value={fields.mpaaTriggeredOn} onChange={set('mpaaTriggeredOn')} {...invalid('mpaa-triggered-on', errors.mpaaTriggeredOn)} />
        </Field>
        <Field id="small-pots-taken" label="Small pots already taken" error={errors.smallPotsTaken}
          hint="From personal pensions (SIPP, personal, GPP), before the case. At most 3 in a lifetime; workplace and SSAS small pots don’t count.">
          <NativeSelect id="small-pots-taken" value={fields.smallPotsTaken} onChange={set('smallPotsTaken')}>
            {[0, 1, 2, 3].map((k) => <option key={k} value={String(k)}>{k === 0 ? 'None' : k}</option>)}
          </NativeSelect>
        </Field>
      </div>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </InlineForm>
  );
}
