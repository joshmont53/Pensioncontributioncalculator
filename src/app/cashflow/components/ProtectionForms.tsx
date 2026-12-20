import { useState, type FormEvent } from 'react';
import {
  BENEFIT_INCREASES, BENEFIT_INCREASE_LABELS, BENEFIT_PERIODS, BENEFIT_PERIOD_LABELS, LIFE_KINDS, LIFE_KIND_LABELS, PAYOUT_DESTINATIONS,
  PAYOUT_DESTINATION_LABELS, PREMIUM_BASES, PREMIUM_BASIS_LABELS, PREMIUM_FREQUENCIES, PREMIUM_FREQUENCY_LABELS, PREMIUM_PAYERS, PREMIUM_PAYER_LABELS, ProtectionPolicySaveSchema, WAITING_WEEKS,
  type BenefitIncrease, type BenefitPeriod, type CoverFallsWith, type CoverShape, type Income, type LifeKind, type PayoutDestination, type Person,
  type PolicyBasis, type PolicyType, type PremiumBasis, type PremiumFrequency, type PremiumPayer, type ProtectionPolicy, type ProtectionPolicySave,
} from '@calc/core/cashflow';
import { ChoiceField, Field, Label, NativeSelect, PanelSection, Switch } from '../../kit';
import { employmentLabel } from '../contributions';
import { toRepositoryError } from '../data/errors';
import { invalid } from '../formHelpers';
import { parseMoney, parsePercent, percentInput } from '../incomes';
import { PanelInput } from './panelFields';

// FAT-104: the policy forms on the Protection page, as the FactProtection board: life cover, family income benefit,
// critical illness and income protection. Beyond the board (rulings, docs/superpowers/plans/2026-12-13-protection.md):
// "Through a job" on every type, "Times salary" on life cover through a job, the mortgage it falls with, the rate for
// "A set rate", and "Policy ends at age" for a 1- or 2-year benefit period.

type Named = { id: string; name: string };
type Errors = Partial<Record<keyof ProtectionPolicySave | 'form', string>>;
type Who = string | 'joint_first' | 'joint_second';

interface Props {
  formId: string;
  label: string;
  caseId: string;
  clientId: string;
  type: PolicyType;
  /** The living clients: whose lives it can cover. Joint policies cover the first two. */
  clients: Person[];
  /** The case's incomes: a policy can be through a client's job. */
  incomes: Income[];
  /** The case's mortgages: what decreasing cover can fall with. */
  mortgages: Named[];
  record?: ProtectionPolicy | null;
  onSave: (values: ProtectionPolicySave) => Promise<void>;
  onDone: () => void;
}

const toMonth = (iso: string | null | undefined) => (iso ? iso.slice(0, 7) : '');
const fromMonth = (m: string) => (m ? `${m}-01` : null);
const text = (n: number | null | undefined) => (n == null ? '' : String(n));
const blankOr = <T,>(t: string, parse: (t: string) => T) => (t.trim() === '' ? null : parse(t));
const TOGGLE_LABEL = 'text-[13.5px] font-normal leading-snug text-ink';

function Toggle({ id, label, checked, onChange }: { id: string; label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-start gap-2.5 sm:col-span-2">
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
      <Label htmlFor={id} className={TOGGLE_LABEL}>{label}</Label>
    </div>
  );
}

/** One form for the four types: the board's sections for the type, Cover, Premium, and (life cover, family income benefit) Trust and payout. */
export function ProtectionForm({ formId, label, caseId, clientId, type, clients, incomes, mortgages, record: r, onSave, onDone }: Props) {
  const joint = clients.length > 1;
  const initialWho: Who | null = r
    ? (r.basis === 'single' ? r.lives[0] ?? null : r.basis)
    : clients.length === 1 ? clients[0].id : null;
  const [who, setWho] = useState<Who | null>(initialWho);
  const [lifeKind, setLifeKind] = useState<LifeKind>(r?.lifeKind ?? 'level_term');
  const [cover, setCover] = useState(text(r?.coverAmount));
  const [multiple, setMultiple] = useState(text(r?.salaryMultiple));
  const [falls, setFalls] = useState<CoverFallsWith>(r?.coverFallsWith ?? 'mortgage');
  const [mortgage, setMortgage] = useState(r?.fallsWithLiabilityId ?? (mortgages.length === 1 ? mortgages[0].id : ''));
  const [fallRate, setFallRate] = useState(percentInput(r?.coverFallRate ?? null));
  const [shape, setShape] = useState<CoverShape>(r?.coverShape ?? 'level');
  const [start, setStart] = useState(r?.startDate ?? '');
  const [end, setEnd] = useState(toMonth(r?.endDate));
  const [benefit, setBenefit] = useState(text(r?.benefitAmount));
  const [increase, setIncrease] = useState<BenefitIncrease>(r?.benefitIncrease ?? 'level');
  const [increaseRate, setIncreaseRate] = useState(percentInput(r?.benefitIncreaseRate ?? null));
  const [waiting, setWaiting] = useState(String(r?.waitingWeeks ?? 13));
  const [period, setPeriod] = useState<BenefitPeriod>(r?.benefitPeriod ?? 'to_age');
  const [age, setAge] = useState(text(r?.endAge));
  const [ownOcc, setOwnOcc] = useState(r?.ownOccupation ?? true);
  const [kids, setKids] = useState(r?.childrenCover ?? false);
  const [premium, setPremium] = useState(text(r?.premiumAmount));
  const [frequency, setFrequency] = useState<PremiumFrequency>(r?.premiumFrequency ?? 'monthly');
  const [basis, setBasis] = useState<PremiumBasis>(r?.premiumBasis ?? 'guaranteed');
  const [trust, setTrust] = useState(r?.inTrust ?? true);
  const [payout, setPayout] = useState<PayoutDestination>(r?.payoutTo ?? (mortgages.length > 0 ? 'clear_mortgage' : 'survivor_cash'));
  const [job, setJob] = useState(r?.employmentIncomeId ?? '');
  // FAT-198: a new policy through a job starts on the employer paying; a saved one keeps what it has
  const [paidBy, setPaidBy] = useState<PremiumPayer>(r?.premiumPaidBy ?? 'employer');
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const names = clients.map((p) => ({ value: p.id, label: p.firstName }));
  const pair = clients.slice(0, 2);
  const whoOptions: { value: Who; label: string }[] = type === 'income_protection' ? names : [
    ...names,
    ...(joint ? (type === 'life'
      ? [{ value: 'joint_first', label: 'Joint, first death' }, { value: 'joint_second', label: 'Joint, second death' }]
      : type === 'family_income_benefit'
        ? [{ value: 'joint_first', label: 'Joint, first death' }]
        : [{ value: 'joint_first', label: `${pair[0].firstName} and ${pair[1].firstName}, first claim` }]) : []),
  ];
  const isJoint = who === 'joint_first' || who === 'joint_second';
  const policyBasis: PolicyBasis = isJoint ? (who as PolicyBasis) : 'single';
  const lives = isJoint ? pair.map((p) => p.id) : who ? [who] : [];
  const jobs = incomes.filter((i) => i.incomeType === 'employment' && i.personId != null && lives.includes(i.personId));
  const jobId = jobs.some((j) => j.id === job) ? job : '';
  const payer: PremiumPayer = jobId ? paidBy : 'me';
  const employer = payer === 'employer';
  const decreasing = lifeKind === 'decreasing_term';
  const term = lifeKind !== 'whole_of_life';

  const money = (t: string) => parseMoney(t) as number;
  const pct = (t: string) => parsePercent(t) as number;
  const base = {
    caseId, clientId, policyType: type, basis: policyBasis, lives,
    premiumAmount: employer && premium.trim() === '' ? null : money(premium), premiumFrequency: frequency, premiumBasis: basis,
    employmentIncomeId: jobId || null, premiumPaidBy: payer,
  };
  const increaseFields = { benefitIncrease: increase, benefitIncreaseRate: increase === 'rate' ? pct(increaseRate) : null };
  const values: ProtectionPolicySave = (() => {
    switch (type) {
      case 'life': return {
        ...base, lifeKind, coverAmount: blankOr(cover, money), salaryMultiple: jobId ? blankOr(multiple, Number) : null,
        coverFallsWith: decreasing ? falls : null, fallsWithLiabilityId: decreasing && falls === 'mortgage' && mortgage ? mortgage : null,
        coverFallRate: decreasing && falls === 'rate' ? pct(fallRate) : null,
        startDate: start || null, endDate: term ? fromMonth(end) : null, inTrust: trust, payoutTo: payout,
      };
      case 'family_income_benefit': return { ...base, benefitAmount: money(benefit), ...increaseFields, endDate: fromMonth(end), inTrust: trust };
      case 'critical_illness': return { ...base, coverAmount: money(cover), coverShape: shape, endDate: fromMonth(end), childrenCover: kids };
      case 'income_protection': return {
        ...base, benefitAmount: money(benefit), waitingWeeks: Number(waiting), benefitPeriod: period, endAge: blankOr(age, Number) as number, ...increaseFields, ownOccupation: ownOcc,
      };
    }
  })();

  function validate(): Errors {
    const res = ProtectionPolicySaveSchema.safeParse(values);
    const errs: Errors = {};
    if (!res.success) {
      for (const i of res.error.issues) {
        const k = String(i.path[0]);
        errs[(k === 'basis' ? 'lives' : k) as keyof Errors] ??= i.message;
      }
    }
    if (!who) errs.lives = type === 'income_protection' ? 'Choose who' : 'Choose whose life';
    if (premium.trim() === '' && !employer) errs.premiumAmount = 'Enter the premium';
    if ((type === 'critical_illness' || (type === 'life' && multiple.trim() === '')) && cover.trim() === '') errs.coverAmount = 'Enter the cover';
    if ((type === 'income_protection' || type === 'family_income_benefit') && benefit.trim() === '') errs.benefitAmount = 'Enter the benefit';
    if (type === 'income_protection' && age.trim() === '') errs.endAge = 'Enter the age';
    if (increase === 'rate' && increaseRate.trim() === '' && (type === 'income_protection' || type === 'family_income_benefit')) errs.benefitIncreaseRate = 'Enter the rate';
    if (type === 'life' && decreasing && falls === 'rate' && fallRate.trim() === '') errs.coverFallRate = 'Enter the rate';
    if (((type === 'life' && term) || type === 'family_income_benefit' || type === 'critical_illness') && !end) errs.endDate = type === 'family_income_benefit' ? 'Enter when it’s paid until' : 'Enter when it ends';
    return errs;
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    const errs = validate();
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

  const livesField = (
    <div className="sm:col-span-2">
      <ChoiceField id="policy-lives" label={type === 'income_protection' ? 'Who' : 'Lives covered'} error={errors.lives} options={whoOptions} value={who} onChange={setWho} />
    </div>
  );
  const increaseField = (
    <>
      <div className="sm:col-span-2">
        <ChoiceField id="policy-increase" label="Benefit increases" error={errors.benefitIncrease}
          options={BENEFIT_INCREASES.map((b) => ({ value: b, label: BENEFIT_INCREASE_LABELS[b] }))} value={increase} onChange={setIncrease} />
      </div>
      {increase === 'rate' && <PanelInput id="policy-increase-rate" label="Rate" kind="pct" value={increaseRate} onChange={setIncreaseRate} error={errors.benefitIncreaseRate} />}
    </>
  );

  return (
    <form id={formId} aria-label={label} noValidate onSubmit={submit}>
      <PanelSection title="Cover">
        <div className="grid gap-3.5 sm:grid-cols-2">
          {type === 'life' && (
            <>
              <div className="sm:col-span-2">
                <ChoiceField id="policy-kind" label="Type" error={errors.lifeKind} options={LIFE_KINDS.map((k) => ({ value: k, label: LIFE_KIND_LABELS[k] }))} value={lifeKind} onChange={setLifeKind} />
              </div>
              {livesField}
              <PanelInput id="policy-cover" label="Cover" kind="money" value={cover} onChange={setCover} error={errors.coverAmount} optional={jobId !== '' && multiple.trim() !== ''} />
              {jobId && (
                <PanelInput id="policy-multiple" label="Times salary" kind="num" value={multiple} onChange={setMultiple} error={errors.salaryMultiple} optional hint="Cover as a multiple of the job’s pay, instead of a sum." />
              )}
              {decreasing && (
                <div className="sm:col-span-2">
                  <ChoiceField id="policy-falls" label="Falls in line with" error={errors.coverFallsWith}
                    options={[{ value: 'mortgage' as const, label: 'The mortgage' }, { value: 'rate' as const, label: 'A set rate' }]} value={falls} onChange={setFalls} />
                </div>
              )}
              {decreasing && falls === 'mortgage' && (
                <Field id="policy-mortgage" label="Mortgage" optional error={errors.fallsWithLiabilityId} hint={mortgages.length === 0 ? 'Add the mortgage under Liabilities.' : undefined}>
                  <NativeSelect id="policy-mortgage" value={mortgage} onChange={(e) => setMortgage(e.target.value)} {...invalid('policy-mortgage', errors.fallsWithLiabilityId)}>
                    <option value="">Not chosen</option>
                    {mortgages.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                  </NativeSelect>
                </Field>
              )}
              {decreasing && falls === 'rate' && <PanelInput id="policy-fall-rate" label="Rate" kind="pct" value={fallRate} onChange={setFallRate} error={errors.coverFallRate} />}
              <PanelInput id="policy-start" label="Started" kind="date" value={start} onChange={setStart} error={errors.startDate} optional />
              {term && <PanelInput id="policy-end" label="Ends" kind="month" value={end} onChange={setEnd} error={errors.endDate} />}
            </>
          )}
          {type === 'family_income_benefit' && (
            <>
              {livesField}
              <PanelInput id="policy-benefit" label="Benefit a year" kind="money" value={benefit} onChange={setBenefit} error={errors.benefitAmount} />
              {increaseField}
              <PanelInput id="policy-end" label="Paid until" kind="month" value={end} onChange={setEnd} error={errors.endDate} />
            </>
          )}
          {type === 'critical_illness' && (
            <>
              {livesField}
              <PanelInput id="policy-cover" label="Cover" kind="money" value={cover} onChange={setCover} error={errors.coverAmount} />
              <div className="sm:col-span-2">
                <ChoiceField id="policy-shape" label="Cover" error={errors.coverShape}
                  options={[{ value: 'level' as const, label: 'Level' }, { value: 'decreasing' as const, label: 'Decreasing' }]} value={shape} onChange={setShape} />
              </div>
              <PanelInput id="policy-end" label="Ends" kind="month" value={end} onChange={setEnd} error={errors.endDate} />
              <Toggle id="policy-kids" label="Includes children’s cover" checked={kids} onChange={setKids} />
            </>
          )}
          {type === 'income_protection' && (
            <>
              {livesField}
              <PanelInput id="policy-benefit" label="Benefit a month" kind="money" value={benefit} onChange={setBenefit} error={errors.benefitAmount} />
              <div className="sm:col-span-2">
                <ChoiceField id="policy-waiting" label="Waiting period" error={errors.waitingWeeks}
                  options={WAITING_WEEKS.map((w) => ({ value: String(w), label: `${w} weeks` }))} value={waiting} onChange={setWaiting} />
              </div>
              <div className="sm:col-span-2">
                <ChoiceField id="policy-period" label="Benefit stops" error={errors.benefitPeriod}
                  options={BENEFIT_PERIODS.map((b) => ({ value: b, label: BENEFIT_PERIOD_LABELS[b] }))} value={period} onChange={setPeriod} />
              </div>
              <PanelInput
                id="policy-age" label={period === 'to_age' ? 'Age' : 'Policy ends at age'} kind="num" value={age} onChange={setAge} error={errors.endAge}
                hint={period === 'to_age' ? undefined : 'Premiums are paid until then.'}
              />
              {increaseField}
              <Toggle id="policy-own-occupation" label="Own occupation definition" checked={ownOcc} onChange={setOwnOcc} />
            </>
          )}
        </div>
      </PanelSection>
      <PanelSection title="Premium">
        <div className="grid gap-3.5 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Field id="policy-job" label="Through a job" optional error={errors.employmentIncomeId}>
              <NativeSelect id="policy-job" value={jobId} onChange={(e) => setJob(e.target.value)} {...invalid('policy-job', errors.employmentIncomeId)}>
                <option value="">None</option>
                {jobs.map((i) => <option key={i.id} value={i.id}>{employmentLabel(i)}</option>)}
              </NativeSelect>
            </Field>
          </div>
          {jobId && (
            <div className="sm:col-span-2">
              <ChoiceField
                id="policy-paid-by" label="Premium paid by" error={errors.premiumPaidBy} value={paidBy} onChange={setPaidBy}
                options={PREMIUM_PAYERS.map((x) => ({ value: x, label: PREMIUM_PAYER_LABELS[x] }))}
                hint={employer
                  ? 'Most cover through work is paid by the employer: death in service, relevant life cover and group income protection. It costs the household nothing, and ends when the job ends.'
                  : 'Premiums are paid only in years the job pays.'}
              />
            </div>
          )}
          <PanelInput
            id="policy-premium" label="Premium" kind="money" value={premium} onChange={setPremium} error={errors.premiumAmount}
            optional={employer} hint={employer ? 'For the record only: no premium goes into spending.' : undefined}
          />
          {!employer && (
            <>
              <ChoiceField id="policy-frequency" label="Paid" options={PREMIUM_FREQUENCIES.map((f) => ({ value: f, label: PREMIUM_FREQUENCY_LABELS[f] }))} value={frequency} onChange={setFrequency} />
              <div className="sm:col-span-2">
                <ChoiceField id="policy-basis" label="Premium basis" error={errors.premiumBasis}
                  options={PREMIUM_BASES.map((b) => ({ value: b, label: PREMIUM_BASIS_LABELS[b] }))} value={basis} onChange={setBasis} />
              </div>
            </>
          )}
        </div>
      </PanelSection>
      {(type === 'life' || type === 'family_income_benefit') && (
        <PanelSection title="Trust and payout">
          <div className="grid gap-3.5 sm:grid-cols-2">
            <Toggle id="policy-trust" label="Written in trust: the payout is outside the estate" checked={trust} onChange={setTrust} />
            {type === 'life' && (
              <div className="sm:col-span-2">
                <ChoiceField id="policy-payout" label="Payout goes to" error={errors.payoutTo}
                  options={PAYOUT_DESTINATIONS.map((d) => ({ value: d, label: PAYOUT_DESTINATION_LABELS[d] }))} value={payout} onChange={setPayout} />
              </div>
            )}
          </div>
        </PanelSection>
      )}
      {errors.form && <p role="alert" className="mt-3 text-sm text-danger">{errors.form}</p>}
      {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
    </form>
  );
}
