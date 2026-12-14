import { useState, type FormEvent, type ReactNode } from 'react';
import {
  CapitalLossesBroughtForwardSetSchema, clientLimitIssue, deathTaxYear, longDate, ONS_COHORT_SOURCE, PENSION_PROTECTIONS, PensionAllowancesSetSchema,
  PersonCreateSchema, Section24BroughtForwardSetSchema, SEXES, statePensionAge, TAX_RESIDENCIES, taxYearLabel, UnusedAnnualAllowanceSetSchema, type UnusedAnnualAllowanceSet,
  type Case, type CasePersonProfile, type PensionAllowancesSet, type PensionProtection, type Person, type PersonCreate, type Sex, type TaxResidency,
} from '@calc/core/cashflow';
import { ChoiceField, ChoicePills, Field, Input, Label, MoneyInput, PanelSection, Switch, Textarea } from '../../kit';
import { fullName } from '../clients';
import { toRepositoryError } from '../data/errors';
import { useRepository } from '../data/RepositoryProvider';
import { fieldErrors, invalid } from '../formHelpers';
import { parseMoney } from '../incomes';
import { SEX_LABELS } from '../labels';
import { parseAgeAtDeath, type LifeExpectancy } from '../lifeExpectancy';
import { ATTITUDE_PILLS } from '../riskLevels';
import { isCertificate, isIp } from '../lumpSumAllowance';

/** The board's short names for the protections (FactPeople). */
const PROTECTION_SHORT: Record<PensionProtection, string> = {
  none: 'None', fp2012: 'FP 2012', fp2014: 'FP 2014', fp2016: 'FP 2016', ip2014: 'IP 2014', ip2016: 'IP 2016',
  primary: 'Primary', enhanced: 'Enhanced', other: 'Other',
};
/** The board's names for tax residency. */
const RESIDENCY_SHORT: Record<TaxResidency, string> = { ruk: 'Rest of the UK', scotland: 'Scotland', wales: 'Wales' };
const RESIDENCY_HINT: Record<TaxResidency, string> = {
  ruk: 'Scotland has its own income tax bands',
  scotland: "Scottish income tax isn't calculated yet. It's planned for a later phase (FAT-36); until then projections will warn.",
  wales: "Welsh income tax rates currently match England's.",
};

type Fields = {
  isClient: boolean; firstName: string; lastName: string; dateOfBirth: string; sex: Sex | ''; taxResidency: TaxResidency; dateOfDeath: string; notes: string;
  /** Life expectancy in this case. */
  ownAge: boolean; age: string;
  /** Pension allowances before the case. */
  lsaUsed: string; lsdbaUsed: string; pensionProtection: PensionProtection; protectedAmount: string; protectedLsa: string; protectedLsdba: string;
  mpaaTriggeredOn: string; smallPotsTaken: string;
  /** Brought forward from before the case. */
  capitalLossesBf: string; section24FinanceCostsBf: string;
  /** Unused pension annual allowance 1, 2 and 3 years before the case (FAT-103); blank: not a member then, or none. */
  unusedAa1: string; unusedAa2: string; unusedAa3: string;
  /** Attitude to risk in this case, 1 to 7 (FAT-171); blank: not recorded. */
  attitudeToRisk: string;
};
type Key = keyof Fields;
type Errors = Partial<Record<Key, string>>;

const num = (n: number | null | undefined) => (n == null || n === 0 ? '' : String(n));
/** A figure where 0 and blank differ (0: a member with none unused; blank: not a member). */
const orBlank = (n: number | null | undefined) => (n == null ? '' : String(n));
const UNUSED_AA_KEYS = ['unusedAa1', 'unusedAa2', 'unusedAa3'] as const;

function fromPerson(p: Person | undefined, profile: CasePersonProfile | undefined, e: LifeExpectancy | undefined): Fields {
  return {
    isClient: p?.isClient ?? false, firstName: p?.firstName ?? '', lastName: p?.lastName ?? '', dateOfBirth: p?.dateOfBirth ?? '', sex: p?.sex ?? '',
    taxResidency: p?.taxResidency ?? 'ruk', dateOfDeath: p?.dateOfDeath ?? '', notes: p?.notes ?? '',
    ownAge: e?.override != null, age: e?.override == null ? '' : String(e.override),
    lsaUsed: num(profile?.lsaUsed), lsdbaUsed: num(profile?.lsdbaUsed), pensionProtection: profile?.pensionProtection ?? 'none',
    protectedAmount: num(profile?.protectedAmount), protectedLsa: num(profile?.protectedLsa), protectedLsdba: num(profile?.protectedLsdba),
    mpaaTriggeredOn: profile?.mpaaTriggeredOn ?? '', smallPotsTaken: String(profile?.smallPotsTaken ?? 0),
    capitalLossesBf: num(profile?.capitalLossesBf), section24FinanceCostsBf: num(profile?.section24FinanceCostsBf),
    unusedAa1: orBlank(profile?.unusedAa1), unusedAa2: orBlank(profile?.unusedAa2), unusedAa3: orBlank(profile?.unusedAa3),
    attitudeToRisk: profile?.attitudeToRisk == null ? '' : String(profile.attitudeToRisk),
  };
}

const personValues = (clientId: string, f: Fields): PersonCreate => ({
  clientId, firstName: f.firstName, lastName: f.lastName, dateOfBirth: f.dateOfBirth || null, sex: f.sex || null, taxResidency: f.taxResidency,
  isClient: f.isClient, dateOfDeath: f.dateOfDeath || null, notes: f.notes,
});

const ALLOWANCE_KEYS = ['lsaUsed', 'lsdbaUsed', 'pensionProtection', 'protectedAmount', 'protectedLsa', 'protectedLsdba', 'mpaaTriggeredOn', 'smallPotsTaken'] as const;

interface Props {
  /** The panel's Save submits this form. */
  formId: string;
  clientId: string;
  /** Everyone in the household (for the two-client limit). */
  people: Person[];
  /** Present when editing. */
  person?: Person;
  /** The case open in the workspace: a client's figures in it are on this form too. */
  caseRecord: Case | null;
  profile?: CasePersonProfile;
  expectancy?: LifeExpectancy;
  /** After everything saved: reload and close. */
  onDone: () => void;
  /** After a save that stopped part-way: reload, keep the panel open. */
  reload: () => void;
}

/**
 * A person on the People page, as the FactPeople board (FAT-186): their details and, for a client in the open case,
 * their life expectancy, pension allowances and brought-forward figures. One Save for all of it: every check runs
 * first, then each part that changed is saved in turn. Same rules as the database and the earlier forms.
 */
export function PersonPanelForm({ formId, clientId, people, person, caseRecord, profile, expectancy: e, onDone, reload }: Props) {
  const repo = useRepository();
  const [fields, setFields] = useState<Fields>(() => fromPerson(person, profile, e));
  const [errors, setErrors] = useState<Errors>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const set = <K extends Key>(k: K, v: Fields[K]) => setFields((f) => ({ ...f, [k]: v }));
  const text = (k: Key) => (ev: { target: { value: string } }) => set(k, ev.target.value as never);
  // the case's figures belong to a saved, living client
  const inCase = Boolean(caseRecord && person && person.isClient && !person.archivedAt && !person.dateOfDeath && fields.isClient);
  const name = fields.firstName || person?.firstName || 'They';

  function allowanceValues(personId: string): PensionAllowancesSet {
    const p = fields.pensionProtection;
    const required = (t: string) => parseMoney(t) ?? null; // blank fails the schema's "Enter the … on the certificate" check
    return {
      caseId: caseRecord!.id, clientId, personId,
      lsaUsed: parseMoney(fields.lsaUsed) ?? 0, lsdbaUsed: parseMoney(fields.lsdbaUsed) ?? 0, pensionProtection: p,
      protectedAmount: isIp(p) ? required(fields.protectedAmount) : null,
      protectedLsa: isCertificate(p) ? required(fields.protectedLsa) : null,
      protectedLsdba: isCertificate(p) ? required(fields.protectedLsdba) : null,
      mpaaTriggeredOn: fields.mpaaTriggeredOn || null,
      smallPotsTaken: fields.smallPotsTaken.trim() === '' ? Number.NaN : Number(fields.smallPotsTaken),
    };
  }

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    const values = personValues(clientId, fields);
    const parsed = PersonCreateSchema.safeParse(values);
    const errs: Errors = parsed.success ? {} : fieldErrors<Key>(parsed.error.issues);
    const limit = clientLimitIssue({ id: person?.id, isClient: fields.isClient, archivedAt: person?.archivedAt ?? null }, people);
    if (limit) errs.isClient ??= limit;

    let age: number | null = null;
    let allowances: PensionAllowancesSet | null = null;
    let s24 = 0;
    let losses = 0;
    let unused: UnusedAnnualAllowanceSet | null = null;
    if (inCase && person && caseRecord) {
      if (e && fields.ownAge) {
        const r = parseAgeAtDeath(fields.age, e, caseRecord.startTaxYear);
        if ('error' in r) errs.age = r.error;
        else age = r.age;
      }
      allowances = allowanceValues(person.id);
      const a = PensionAllowancesSetSchema.safeParse(allowances);
      if (!a.success) Object.assign(errs, { ...fieldErrors<Key>(a.error.issues), ...errs });
      s24 = parseMoney(fields.section24FinanceCostsBf) ?? 0;
      const s = Section24BroughtForwardSetSchema.safeParse({ ...ids(person.id), section24FinanceCostsBf: s24 });
      if (!s.success) errs.section24FinanceCostsBf ??= s.error.issues[0].message;
      losses = parseMoney(fields.capitalLossesBf) ?? 0;
      const l = CapitalLossesBroughtForwardSetSchema.safeParse({ ...ids(person.id), capitalLossesBf: losses });
      if (!l.success) errs.capitalLossesBf ??= l.error.issues[0].message;
      const blankOr = (t: string) => (t.trim() === '' ? null : parseMoney(t) ?? Number.NaN);
      unused = { ...ids(person.id), unusedAa1: blankOr(fields.unusedAa1), unusedAa2: blankOr(fields.unusedAa2), unusedAa3: blankOr(fields.unusedAa3) };
      const u = UnusedAnnualAllowanceSetSchema.safeParse(unused);
      if (!u.success) Object.assign(errs, { ...fieldErrors<Key>(u.error.issues), ...errs });
    }
    setErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setError(null);
    setSaving(true);
    let saved = false;
    try {
      if (!person) await repo.people.create(values);
      else {
        const { clientId: _clientId, ...patch } = values;
        await repo.people.update(person.id, patch);
      }
      saved = true;
      if (inCase && person && caseRecord) {
        if (e && age !== e.override) await repo.profiles.setAgeAtDeath({ ...ids(person.id), ageAtDeath: age });
        if (allowances && ALLOWANCE_KEYS.some((k) => (allowances as Record<string, unknown>)[k] !== (profile?.[k] ?? defaults[k]))) {
          await repo.profiles.setPensionAllowances(allowances);
        }
        if (s24 !== (profile?.section24FinanceCostsBf ?? 0)) await repo.profiles.setSection24BroughtForward({ ...ids(person.id), section24FinanceCostsBf: s24 });
        if (losses !== (profile?.capitalLossesBf ?? 0)) await repo.profiles.setCapitalLossesBroughtForward({ ...ids(person.id), capitalLossesBf: losses });
        if (unused && UNUSED_AA_KEYS.some((k) => unused![k] !== (profile?.[k] ?? null))) await repo.profiles.setUnusedAnnualAllowance(unused);
        const attitude = fields.attitudeToRisk === '' ? null : Number(fields.attitudeToRisk);
        if (attitude !== (profile?.attitudeToRisk ?? null)) await repo.profiles.setAttitudeToRisk({ ...ids(person.id), attitudeToRisk: attitude });
      }
      onDone();
    } catch (err) {
      setError(toRepositoryError(err).message);
      if (saved) reload();
    } finally {
      setSaving(false);
    }
  }
  function ids(personId: string) {
    return { caseId: caseRecord!.id, clientId, personId };
  }

  const optional = !fields.isClient;
  const sectionHasError = (keys: readonly Key[]) => keys.some((k) => errors[k]);
  const money = (k: Key, id: string, label: string) => (
    <Field id={id} label={label} optional error={errors[k]}>
      <MoneyInput id={id} value={fields[k] as string} onChange={text(k)} {...invalid(id, errors[k])} />
    </Field>
  );
  const choice = (id: string, label: string, opt: boolean, control: ReactNode, k?: Key, hint?: ReactNode) => (
    <div className="space-y-2">
      <p id={id} className="text-sm font-medium text-ink">{label}{opt && <span className="font-normal text-ink-muted"> (optional)</span>}</p>
      {control}
      {hint && !(k && errors[k]) && <p className="text-xs text-ink-muted">{hint}</p>}
      {k && errors[k] && <p id={`${id}-error`} className="text-sm text-danger">{errors[k]}</p>}
    </div>
  );

  const spa = person?.dateOfBirth ? statePensionAge(person.dateOfBirth) : null;
  const onsHint = e?.ons && person?.dateOfBirth
    ? `ONS ${ONS_COHORT_SOURCE.edition} cohort tables: ${name} ${e.ons.ageAtDeath}, in ${taxYearLabel(deathTaxYear(person.dateOfBirth, e.ons.ageAtDeath))}`
    : 'The ONS figure needs a date of birth and sex';
  const spaHint = spa ? ` · State Pension age ${spa.date ? `${spa.description}, on ${longDate(spa.date)}` : spa.description}` : '';
  const before = caseRecord ? taxYearLabel(caseRecord.startTaxYear) : '';
  const p = fields.pensionProtection;

  return (
    <form id={formId} aria-label={person ? `Edit ${fullName(person)}` : 'Add person'} noValidate onSubmit={(ev) => (saving ? ev.preventDefault() : void submit(ev))}>
      <PanelSection title="Details">
        <div className="grid gap-3.5 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <div className="flex items-start gap-2.5">
              <Switch id="person-is-client" checked={fields.isClient} onCheckedChange={(v) => set('isClient', v)} {...invalid('person-is-client', errors.isClient)} />
              <Label htmlFor="person-is-client" className="text-[13.5px] font-normal leading-snug text-ink">Client: modelled in the cash flow</Label>
            </div>
            {errors.isClient
              ? <p id="person-is-client-error" className="mt-1 text-sm text-danger">{errors.isClient}</p>
              : <p className="mt-1 text-xs text-ink-muted">At most two clients. A client needs a date of birth and sex.</p>}
          </div>
          <Field id="person-first-name" label="First name" error={errors.firstName}>
            <Input id="person-first-name" value={fields.firstName} onChange={text('firstName')} autoFocus {...invalid('person-first-name', errors.firstName)} />
          </Field>
          <Field id="person-last-name" label="Last name" optional>
            <Input id="person-last-name" value={fields.lastName} onChange={text('lastName')} />
          </Field>
          <Field id="person-dob" label="Date of birth" optional={optional} error={errors.dateOfBirth}>
            <Input id="person-dob" type="date" value={fields.dateOfBirth} onChange={text('dateOfBirth')} {...invalid('person-dob', errors.dateOfBirth)} />
          </Field>
          {choice('person-sex', 'Sex', optional, (
            <ChoicePills label="Sex" options={SEXES.map((s) => ({ value: s, label: SEX_LABELS[s] }))} value={fields.sex || null}
              onChange={(v) => set('sex', fields.sex === v && optional ? '' : v)} invalid={Boolean(errors.sex)} describedBy={errors.sex ? 'person-sex-error' : undefined} />
          ), 'sex', 'Used for life expectancy')}
          <div className="sm:col-span-2">
            {choice('person-tax-residency', 'Income tax residency', false, (
              <ChoicePills label="Income tax residency" options={TAX_RESIDENCIES.map((r) => ({ value: r, label: RESIDENCY_SHORT[r] }))} value={fields.taxResidency} onChange={(v) => set('taxResidency', v)} />
            ), 'taxResidency', RESIDENCY_HINT[fields.taxResidency])}
          </div>
          <Field id="person-dod" label="Date of death (if deceased)" optional error={errors.dateOfDeath}>
            <Input id="person-dod" type="date" value={fields.dateOfDeath} onChange={text('dateOfDeath')} {...invalid('person-dod', errors.dateOfDeath)} />
          </Field>
          <div className="sm:col-span-2">
            <Field id="person-notes" label="Notes" optional>
              <Textarea id="person-notes" value={fields.notes} onChange={text('notes')} rows={3} />
            </Field>
          </div>
        </div>
      </PanelSection>

      {inCase && e && (
        <PanelSection title="Life expectancy in this case">
          <div className="grid gap-3.5 sm:grid-cols-2">
            <div className="sm:col-span-2">
              {choice('person-life', 'Age at death', false, (
                <ChoicePills label="Life expectancy" options={[{ value: 'ons', label: 'ONS default' }, { value: 'own', label: 'Set my own' }]} value={fields.ownAge ? 'own' : 'ons'}
                  onChange={(v) => set('ownAge', v === 'own')} />
              ), undefined, `${onsHint}${spaHint}`)}
            </div>
            {fields.ownAge && (
              <Field id="person-age-at-death" label="Age at death" error={errors.age} hint={caseRecord ? `Applies to every scenario in ${caseRecord.name}.` : undefined}>
                <Input id="person-age-at-death" inputMode="numeric" placeholder={e.ons ? String(e.ons.ageAtDeath) : undefined} value={fields.age} onChange={text('age')} {...invalid('person-age-at-death', errors.age)} />
              </Field>
            )}
          </div>
        </PanelSection>
      )}

      {inCase && (
        <PanelSection title="Attitude to risk in this case">
          <ChoiceField
            id="person-attitude" label="Attitude to risk" optional
            options={[...ATTITUDE_PILLS, { value: '', label: 'Not recorded' }]} value={fields.attitudeToRisk} onChange={(v) => set('attitudeToRisk', v)}
            hint={`Investments and pensions with a higher risk level are flagged on Assets. Applies to every scenario in ${caseRecord!.name}.`}
          />
        </PanelSection>
      )}

      {inCase && (
        <PanelSection title={`Pension allowances before ${before}`} note="No lifetime allowance: abolished April 2024." more forceOpen={sectionHasError(ALLOWANCE_KEYS)}>
          <div className="grid gap-3.5 sm:grid-cols-2">
            {money('lsaUsed', 'lsa-used', 'Lump sum allowance already used')}
            {money('lsdbaUsed', 'lsdba-used', 'Lump sum and death benefit allowance used')}
            <div className="sm:col-span-2">
              {choice('lsa-protection', 'Protection', false, (
                <ChoicePills label="Protection" options={PENSION_PROTECTIONS.map((x) => ({ value: x, label: PROTECTION_SHORT[x] }))} value={p} onChange={(v) => set('pensionProtection', v)} />
              ), 'pensionProtection')}
            </div>
            {isIp(p) && (
              <Field id="lsa-protected-amount" label="Protected amount" error={errors.protectedAmount}>
                <MoneyInput id="lsa-protected-amount" value={fields.protectedAmount} onChange={text('protectedAmount')} {...invalid('lsa-protected-amount', errors.protectedAmount)} />
              </Field>
            )}
            {isCertificate(p) && (
              <>
                <Field id="lsa-protected-lsa" label="Protected lump sum allowance" error={errors.protectedLsa}>
                  <MoneyInput id="lsa-protected-lsa" value={fields.protectedLsa} onChange={text('protectedLsa')} {...invalid('lsa-protected-lsa', errors.protectedLsa)} />
                </Field>
                <Field id="lsa-protected-lsdba" label="Protected lump sum and death benefit allowance" error={errors.protectedLsdba}>
                  <MoneyInput id="lsa-protected-lsdba" value={fields.protectedLsdba} onChange={text('protectedLsdba')} {...invalid('lsa-protected-lsdba', errors.protectedLsdba)} />
                </Field>
              </>
            )}
            <Field id="mpaa-triggered-on" label="MPAA triggered on" optional error={errors.mpaaTriggeredOn} hint="Leave blank if it hasn’t been">
              <Input id="mpaa-triggered-on" type="date" value={fields.mpaaTriggeredOn} onChange={text('mpaaTriggeredOn')} {...invalid('mpaa-triggered-on', errors.mpaaTriggeredOn)} />
            </Field>
            <Field id="small-pots-taken" label="Small pots already taken" error={errors.smallPotsTaken}>
              <Input id="small-pots-taken" inputMode="numeric" value={fields.smallPotsTaken} onChange={text('smallPotsTaken')} {...invalid('small-pots-taken', errors.smallPotsTaken)} />
            </Field>
          </div>
        </PanelSection>
      )}

      {inCase && (
        <PanelSection title={`Brought forward from before ${before}`} more forceOpen={sectionHasError(['capitalLossesBf', 'section24FinanceCostsBf', ...UNUSED_AA_KEYS])}>
          <div className="grid gap-3.5 sm:grid-cols-2">
            {money('capitalLossesBf', 'cgt-bf', 'Capital losses')}
            {money('section24FinanceCostsBf', 's24-bf', 'Finance costs (Section 24)')}
            {caseRecord && UNUSED_AA_KEYS.map((k, i) => money(k, `unused-aa-${i + 1}`, `Unused annual allowance ${taxYearLabel(caseRecord.startTaxYear - 1 - i)}`))}
          </div>
          <p className="mt-2 text-xs text-ink-muted">Unused pension annual allowance carries forward 3 years. Leave a year blank if {name} wasn’t in a pension scheme then.</p>
        </PanelSection>
      )}

      {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
    </form>
  );
}

const defaults: Record<(typeof ALLOWANCE_KEYS)[number], unknown> = {
  lsaUsed: 0, lsdbaUsed: 0, pensionProtection: 'none', protectedAmount: null, protectedLsa: null, protectedLsdba: null, mpaaTriggeredOn: null, smallPotsTaken: 0,
};
