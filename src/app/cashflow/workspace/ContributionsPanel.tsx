import { useState, type FormEvent } from 'react';
import {
  CONTRIBUTION_ESCALATION_TYPES, ContributionSaveSchema, taxYearLabel,
  type AssumptionOverride, type Contribution, type ContributionEscalationType, type ContributionFrequency, type ContributionSave, type DcPension, type IncomeWithDetails, type Investment, type LisaSettings, type Person,
} from '@calc/core/cashflow';
import { Badge, Button, ConfirmDialog, Field, InlineForm, Input, NativeSelect } from '../../kit';
import { fullName } from '../clients';
import { useRepository } from '../data/RepositoryProvider';
import { toRepositoryError } from '../data/errors';
import { invalid } from '../formHelpers';
import { CONTRIBUTION_METHOD_NOTES, contributionSummary, giftAidFor, lisaAgeNote, lisaPaymentsOf, pensionContributionsOf } from '../contributions';
import { lisaTerms } from '../investments';
import { formatMoney, formatRate } from '../../format';
import { incomeYearChoices, parseMoney, parsePercent, percentInput } from '../incomes';
import { ESCALATION_LABELS } from '../labels';

interface Props {
  caseId: string;
  clientId: string;
  caseStartTaxYear: number;
  /** Everyone in the household, archived included (a record may name someone since archived). */
  people: Person[];
  contributions: Contribution[];
  dcPensions: DcPension[];
  incomes: IncomeWithDetails[];
  /** Opens a pot in Pensions, where its contributions are edited. */
  onOpenPension?: (id: string) => void;
  /** Investments, for the Lifetime ISAs payments go into (FAT-97). */
  investments?: Investment[];
  /** The settings' overrides and the open scenario, for the Lifetime ISA terms in the note. */
  overrides?: AssumptionOverride[];
  scenarioId?: string | null;
  reload: () => void;
}

/**
 * The Contributions section (FAT-83): each client's pension contributions
 * (edited under their pot in Pensions), Gift Aid donations and Lifetime ISA
 * payments (FAT-97; both edited here). Case facts, so the same in every
 * scenario. ISA and GIA contributions join in Phase 4 (FAT-103).
 */
export function ContributionsPanel({ caseId, clientId, caseStartTaxYear, people, contributions, dcPensions, incomes, onOpenPension, investments = [], overrides = [], scenarioId = null, reload }: Props) {
  const repo = useRepository();
  const [editing, setEditing] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<Contribution | null>(null);
  const [error, setError] = useState<string | null>(null);
  const clients = people.filter((p) => p.isClient && !p.archivedAt && !p.dateOfDeath);
  // the clients, plus anyone a contribution still names
  const shown = people.filter((p) => clients.includes(p) || contributions.some((c) => c.personId === p.id));
  const summary = (c: Contribution) => contributionSummary(c, incomes, caseStartTaxYear);

  async function save(id: string | null, values: ContributionSave) {
    await repo.contributions.save(id, values);
    reload();
  }
  async function remove(c: Contribution) {
    setError(null);
    try {
      await repo.contributions.delete(c.id);
      reload();
    } catch (err) {
      setError(toRepositoryError(err).message);
    }
  }
  const lisaS = lisaTerms(caseStartTaxYear, overrides, caseId, scenarioId);
  const lisasOf = (personId: string) => investments.filter((i) => i.wrapper === 'lisa' && i.owners.some((o) => o.personId === personId));
  const form = (personId: string, c: Contribution | null) => (
    <GiftAidForm caseId={caseId} clientId={clientId} caseStartTaxYear={caseStartTaxYear} personId={personId} clients={clients} contribution={c} onSave={save} onDone={() => setEditing(null)} />
  );
  const lisaForm = (personId: string, c: Contribution | null) => (
    <GiftAidForm caseId={caseId} clientId={clientId} caseStartTaxYear={caseStartTaxYear} personId={personId} clients={clients} contribution={c} onSave={save} onDone={() => setEditing(null)} lisa={{ accounts: lisasOf(personId), terms: lisaS }} />
  );

  if (clients.length === 0 && contributions.length === 0) return <p className="text-sm text-ink-muted">Add a client under People first.</p>;

  return (
    <div className="space-y-6 text-sm">
      {shown.map((p) => {
        const pension = pensionContributionsOf(contributions, p.id);
        const gifts = giftAidFor(contributions, p.id);
        const lisaPays = lisaPaymentsOf(contributions, p.id);
        const lisas = lisasOf(p.id);
        const name = fullName(p);
        return (
          <section key={p.id} aria-label={name} className="space-y-3">
            <h3 className="font-medium text-ink">{name}</h3>

            <div role="group" aria-label={`${name}’s pension contributions`} className="space-y-1">
              <p className="text-ink-muted">Pension contributions</p>
              {pension.length === 0 && <p className="text-ink-muted">None. Add them under a pension pot in Pensions.</p>}
              <ul className="space-y-2">
                {pension.map((c) => {
                  const pot = dcPensions.find((d) => d.id === c.assetId);
                  return (
                    <li key={c.id} className="rounded-xl border border-dashed border-line">
                      <button
                        type="button" onClick={() => pot && onOpenPension?.(pot.id)} aria-label={`Open ${summary(c)}, in Pensions`}
                        className="flex w-full items-start justify-between gap-3 rounded-xl px-4 py-3 text-left"
                      >
                        <span className="min-w-0">
                          <span className="flex flex-wrap items-center gap-2">
                            <span className="font-medium text-ink">Into {pot?.provider ?? 'a pension'}</span>
                            <Badge tone="outline">From Pensions</Badge>
                          </span>
                          <span className="mt-0.5 block text-ink-muted">{summary(c)}</span>
                        </span>
                        <span className="shrink-0 text-xs text-ink-muted underline underline-offset-4">Edit in Pensions</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>

            <div role="group" aria-label={`${name}’s Gift Aid donations`} className="space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-ink-muted">Gift Aid donations</p>
                {clients.includes(p) && editing !== `new:${p.id}` && (
                  <Button type="button" size="sm" variant="secondary" onClick={() => setEditing(`new:${p.id}`)} aria-label={`Add Gift Aid donation for ${name}`}>Add Gift Aid donation</Button>
                )}
              </div>
              {gifts.length === 0 && editing !== `new:${p.id}` && <p className="text-ink-muted">None.</p>}
              <ul className="space-y-1">
                {gifts.map((c) => (
                  <li key={c.id} aria-label={summary(c)}>
                    {editing === c.id ? form(p.id, c) : (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line px-4 py-2">
                        <span className="text-ink">{summary(c)}</span>
                        <span className="flex gap-2">
                          <Button type="button" size="sm" variant="secondary" onClick={() => setEditing(c.id)} aria-label={`Edit ${summary(c)}`}>Edit</Button>
                          <Button type="button" size="sm" variant="secondary" className="text-danger" onClick={() => setDeleting(c)} aria-label={`Delete ${summary(c)}`}>Delete</Button>
                        </span>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
              {editing === `new:${p.id}` && form(p.id, null)}
            </div>

            <div role="group" aria-label={`${name}’s Lifetime ISA payments`} className="space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-ink-muted">Lifetime ISA payments</p>
                {clients.includes(p) && lisas.length > 0 && editing !== `new-lisa:${p.id}` && (
                  <Button type="button" size="sm" variant="secondary" onClick={() => setEditing(`new-lisa:${p.id}`)} aria-label={`Add Lifetime ISA payment for ${name}`}>Add Lifetime ISA payment</Button>
                )}
              </div>
              {lisaPays.length === 0 && editing !== `new-lisa:${p.id}` && <p className="text-ink-muted">{lisas.length > 0 ? 'None.' : 'None. Add a Lifetime ISA under Assets first.'}</p>}
              <ul className="space-y-1">
                {lisaPays.map((c) => (
                  <li key={c.id} aria-label={summary(c)}>
                    {editing === c.id ? lisaForm(p.id, c) : (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line px-4 py-2">
                        <span className="min-w-0">
                          <span className="block font-medium text-ink">Into {investments.find((i) => i.id === c.assetId)?.name ?? 'a Lifetime ISA'}</span>
                          <span className="block text-ink-muted">{summary(c)}</span>
                          <LisaAgeWarning note={lisaAgeNote(c, p, caseStartTaxYear, lisaS)} />
                        </span>
                        <span className="flex gap-2">
                          <Button type="button" size="sm" variant="secondary" onClick={() => setEditing(c.id)} aria-label={`Edit ${summary(c)}`}>Edit</Button>
                          <Button type="button" size="sm" variant="secondary" className="text-danger" onClick={() => setDeleting(c)} aria-label={`Delete ${summary(c)}`}>Delete</Button>
                        </span>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
              {editing === `new-lisa:${p.id}` && lisaForm(p.id, null)}
            </div>
          </section>
        );
      })}
      <p className="text-ink-muted">
        Gift Aid donations are paid from the client’s cash reserve. The charity claims basic rate tax on top; the client’s basic and higher rate
        bands are extended by the grossed up amount, which also comes off adjusted net income for the personal allowance taper. If they pay
        less tax than the charities claim, the difference is charged. Lifetime ISA payments are paid from take-home pay too, with the government
        bonus added to the account. ISA and other contributions come in Phase 4.
      </p>
      {error && <p role="alert" className="text-danger">{error}</p>}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={deleting?.method === 'personal_no_relief' ? 'Delete this Lifetime ISA payment?' : 'Delete this Gift Aid donation?'}
        description={deleting ? `${summary(deleting)}. It’s removed from every scenario.` : ''}
        confirmLabel={deleting?.method === 'personal_no_relief' ? 'Delete payment' : 'Delete donation'}
        onConfirm={() => deleting && remove(deleting)}
      />
    </div>
  );
}

type Key = 'personId' | 'assetId' | 'charityName' | 'employeeValue' | 'frequency' | 'startTaxYear' | 'endTaxYear' | 'escalationType' | 'escalationRate';

/** Whether a client's Lifetime ISA payments will go in, by their age (FAT-97): a warning when none will, a note when only some will. */
function LisaAgeWarning({ note }: { note: ReturnType<typeof lisaAgeNote> }) {
  if (!note) return null;
  return <span role={note.level === 'none' ? 'alert' : undefined} className={`block ${note.level === 'none' ? 'text-danger' : 'text-ink-muted'}`}>{note.text}</span>;
}

/**
 * A Gift Aid donation, or with `lisa` a Lifetime ISA payment (FAT-97): the same amount, frequency, years and increases,
 * paid from take-home pay; a Lifetime ISA in place of the charity.
 */
function GiftAidForm({ caseId, clientId, caseStartTaxYear, personId, clients, contribution: c, onSave, onDone, lisa }: {
  caseId: string; clientId: string; caseStartTaxYear: number; personId: string; clients: Person[]; contribution: Contribution | null;
  onSave: (id: string | null, values: ContributionSave) => Promise<void>; onDone: () => void;
  lisa?: { accounts: Investment[]; terms: LisaSettings };
}) {
  const [charity, setCharity] = useState(c?.charityName ?? '');
  const [account, setAccount] = useState(c?.assetId ?? lisa?.accounts[0]?.id ?? '');
  const [amount, setAmount] = useState(c?.employeeValue != null ? String(c.employeeValue) : '');
  const [frequency, setFrequency] = useState<ContributionFrequency>(c?.frequency ?? (lisa ? 'annual' : 'monthly'));
  const [startYear, setStartYear] = useState(c?.startTaxYear != null ? String(c.startTaxYear) : '');
  const [endYear, setEndYear] = useState(c?.endTaxYear != null ? String(c.endTaxYear) : '');
  const [escalation, setEscalation] = useState<ContributionEscalationType>(c?.escalationType ?? 'none');
  const [escalationRate, setEscalationRate] = useState(percentInput(c?.escalationRate ?? null));
  const [errors, setErrors] = useState<Partial<Record<Key, string>>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const oneOff = frequency === 'one_off';
  const years = incomeYearChoices(caseStartTaxYear, [c?.startTaxYear ?? null, c?.endTaxYear ?? null]);
  const who = clients.find((p) => p.id === personId);

  const values: ContributionSave = {
    caseId, clientId, personId, employmentIncomeId: null,
    ...(lisa
      ? { assetId: account || null, charityName: null, method: 'personal_no_relief' as const, employeeAmountIsNet: false }
      : { assetId: null, charityName: charity, method: 'gift_aid' as const, employeeAmountIsNet: true }),
    employeeBasis: 'amount', employeeValue: parseMoney(amount) ?? (undefined as unknown as null),
    employerBasis: null, employerValue: null,
    frequency,
    startTaxYear: startYear === '' ? null : Number(startYear),
    endTaxYear: endYear === '' || oneOff ? null : Number(endYear),
    escalationType: oneOff ? 'none' : escalation,
    escalationRate: !oneOff && escalation === 'fixed' ? (parsePercent(escalationRate) ?? (undefined as unknown as null)) : null,
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    const r = ContributionSaveSchema.safeParse(values);
    const errs: Partial<Record<Key, string>> = {};
    if (!r.success) for (const i of r.error.issues) errs[String(i.path[0]) as Key] ??= i.message;
    setErrors(errs);
    if (!r.success) return;
    setError(null);
    setSaving(true);
    try {
      await onSave(c?.id ?? null, values);
      onDone();
    } catch (err) {
      setError(toRepositoryError(err).message);
    } finally {
      setSaving(false);
    }
  }

  const select = <T extends string>(id: string, k: Key, label: string, value: T, set: (v: T) => void, options: [T, string][], hint?: string) => (
    <Field id={id} label={label} error={errors[k]} hint={hint}>
      <NativeSelect id={id} value={value} onChange={(e) => set(e.target.value as T)} {...invalid(id, errors[k])}>
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </NativeSelect>
    </Field>
  );
  const box = (id: string, k: Key, label: string, value: string, set: (v: string) => void, hint?: string, decimal = true) => (
    <Field id={id} label={label} error={errors[k]} hint={hint}>
      <Input id={id} inputMode={decimal ? 'decimal' : undefined} value={value} onChange={(e) => set(e.target.value)} {...invalid(id, errors[k])} />
    </Field>
  );
  const yearOptions = (blank: string): [string, string][] => [['', blank], ...years.map((y) => [String(y), taxYearLabel(y)] as [string, string])];

  return (
    <InlineForm
      label={`${lisa ? 'Lifetime ISA payment' : 'Gift Aid donation'}${who ? ` by ${fullName(who)}` : ''}`} onSubmit={submit} onCancel={onDone} saving={saving}
      submitLabel={lisa ? (c ? 'Save payment' : 'Add payment') : (c ? 'Save donation' : 'Add donation')}
    >
      <p className="text-sm text-ink-muted">
        {lisa
          ? `${CONTRIBUTION_METHOD_NOTES.personal_no_relief} The government adds a ${formatRate(lisa.terms.bonusRate)} bonus, on up to ${formatMoney(lisa.terms.limit)} a year, from ${lisa.terms.minAge} until ${lisa.terms.maxAge}.`
          : CONTRIBUTION_METHOD_NOTES.gift_aid}
      </p>
      {lisa && who && <LisaAgeWarning note={lisaAgeNote({ startTaxYear: startYear ? Number(startYear) : null, endTaxYear: endYear ? Number(endYear) : null }, who, caseStartTaxYear, lisa.terms)} />}
      <div className="grid gap-4 sm:grid-cols-3">
        {lisa
          ? select('lisa-account', 'assetId', 'Lifetime ISA', account, setAccount, lisa.accounts.map((i) => [i.id, i.name]))
          : box('gift-aid-charity', 'charityName', 'Charity', charity, setCharity, undefined, false)}
        {box('gift-aid-amount', 'employeeValue', 'Amount paid (£)', amount, setAmount, lisa ? 'What the client pays in, before the bonus.' : 'What the client gives, before the charity claims the tax.')}
        {select('gift-aid-frequency', 'frequency', 'Paid', frequency, setFrequency, [['monthly', 'A month'], ['annual', 'A year'], ['one_off', 'One-off']])}
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {select('gift-aid-start', 'startTaxYear', oneOff ? 'Paid in' : 'First year', startYear, setStartYear, yearOptions(oneOff ? 'Choose a year' : 'From the start'))}
        {!oneOff && select('gift-aid-end', 'endTaxYear', 'Last year (optional)', endYear, setEndYear, yearOptions('For as long as modelled'))}
      </div>
      {!oneOff && (
        <div className="grid gap-4 sm:grid-cols-3">
          {select('gift-aid-escalation', 'escalationType', 'How the amount increases', escalation, setEscalation, CONTRIBUTION_ESCALATION_TYPES.map((t) => [t, ESCALATION_LABELS[t]]))}
          {escalation === 'fixed' && box('gift-aid-escalation-rate', 'escalationRate', 'Increase (% a year)', escalationRate, setEscalationRate)}
        </div>
      )}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </InlineForm>
  );
}
