import { useState } from 'react';
import { ONS_COHORT_SOURCE, deathTaxYear, statePensionAge, taxYearLabel } from '@calc/core/cashflow';
import { Button, cardClass, Input, Label } from '../../kit';
import { formatDate } from '../../format';
import { SEX_LABELS } from '../labels';
import { parseAgeAtDeath, type LifeExpectancy } from '../lifeExpectancy';

interface Props {
  startTaxYear: number;
  /** Clients only. */
  expectancies: LifeExpectancy[];
  /** Saves an override (a number) or clears it (null). */
  onSave: (personId: string, ageAtDeath: number | null) => Promise<void>;
  /** The case, for "applies to every scenario in …". */
  caseName?: string;
}

/** Each client's age at death for this case: the ONS default, or the adviser's override. A card per client (FAT-155). */
export function LifeExpectancyPanel({ startTaxYear, expectancies, onSave, caseName }: Props) {
  return (
    <section aria-label="Life expectancy" className="space-y-3">
      {expectancies.length === 0 ? (
        <p className={`${cardClass} px-6 py-4 text-sm text-ink-muted`}>Add a client to the household to model their lifetime.</p>
      ) : (
        <ul className="grid gap-3.5 md:grid-cols-2">
          {expectancies.map((e) => (
            // keyed on the saved value, so the box resets after a save or reset
            <PersonCard key={`${e.person.id}:${e.override ?? ''}`} e={e} startTaxYear={startTaxYear} onSave={onSave} caseName={caseName} />
          ))}
        </ul>
      )}
      <p className="text-xs text-ink-muted">
        Default: {' '}
        <a href={ONS_COHORT_SOURCE.url} target="_blank" rel="noreferrer" className="underline underline-offset-4">
          Office for National Statistics, {ONS_COHORT_SOURCE.title}
        </a>
        , {ONS_COHORT_SOURCE.edition} (published {formatDate(ONS_COHORT_SOURCE.published)}). Expectation at the exact age on the
        valuation date, rounded to the nearest whole age. Each person is assumed to die in the tax year in which they reach that age.
        {caseName && ` The age at death applies to every scenario in ${caseName}.`}
      </p>
    </section>
  );
}

function PersonCard({ e, startTaxYear, onSave, caseName }: { e: LifeExpectancy; startTaxYear: number; onSave: Props['onSave']; caseName?: string }) {
  const { person, ons, override } = e;
  const name = person.firstName;
  const spa = person.dateOfBirth ? statePensionAge(person.dateOfBirth) : null;
  const missing = !person.dateOfBirth
    ? `Add ${name}’s date of birth to work out ages and life expectancy.`
    : !person.sex
      ? `Add ${name}’s sex to see the ONS figure.`
      : null;
  const row = 'flex items-baseline justify-between gap-4 py-1.5';

  return (
    <li aria-label={name} className={`${cardClass} px-5 py-4 text-sm`}>
      <h3 className="mb-2 text-base font-semibold text-ink">{[person.firstName, person.lastName].filter(Boolean).join(' ')}</h3>
      <p className="mb-1 text-xs text-ink-muted">
        {[person.dateOfBirth && `Born ${formatDate(person.dateOfBirth)}`, person.sex && SEX_LABELS[person.sex]].filter(Boolean).join(' · ') || 'No date of birth or sex'}
      </p>
      <dl className="divide-y divide-line-soft tabular-nums">
        <div className={row}>
          <dt className="text-ink-2">ONS cohort life expectancy</dt>
          <dd className="text-right text-ink">
            {ons ? <>to age {ons.ageAtDeath} <span className="text-xs text-ink-muted">({ons.exactAge.toFixed(1)} now + {ons.expectation.toFixed(1)} years)</span></> : '—'}
          </dd>
        </div>
        <div className={row}>
          <dt className="text-ink-2">Age at death used</dt>
          <dd className="text-right text-ink">{e.ageAtDeath != null ? `${e.ageAtDeath} (${override != null ? `set for ${caseName ?? 'this case'}` : 'ONS'})` : '—'}</dd>
        </div>
        <div className={row}>
          <dt className="text-ink-2">Final modelled year</dt>
          <dd className="text-right text-ink">{e.ageAtDeath != null && person.dateOfBirth ? taxYearLabel(deathTaxYear(person.dateOfBirth, e.ageAtDeath)) : '—'}</dd>
        </div>
        <div className={row}>
          <dt className="text-ink-2">State Pension age</dt>
          <dd className="text-right text-ink">{spa ? (spa.date ? `${spa.description}, on ${formatDate(spa.date)}` : spa.description) : '—'}</dd>
        </div>
      </dl>
      {missing && <p className="mt-2 text-warn">{missing}</p>}
      {override != null && e.minAge != null && override < e.minAge && (
        <p className="mt-2 text-warn">This is before the first projected year. Enter {e.minAge} or more.</p>
      )}
      <div className="mt-3 border-t border-line pt-3">
        <AgeAtDeathForm e={e} startTaxYear={startTaxYear} onSave={onSave} />
      </div>
    </li>
  );
}

/**
 * The age-at-death box: Save checks it as the engine would (`parseAgeAtDeath`), and "Use ONS default"
 * clears the override. Used here and in the People panel (FAT-154). Key it on the saved value so it
 * resets after a save.
 */
export function AgeAtDeathForm({ e, startTaxYear, onSave, idPrefix = 'age-at-death' }: { e: LifeExpectancy; startTaxYear: number; onSave: Props['onSave']; idPrefix?: string }) {
  const { person, ons, override } = e;
  const name = person.firstName;
  const [text, setText] = useState(override == null ? '' : String(override));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const inputId = `${idPrefix}-${person.id}`;

  async function save(value: number | null) {
    setError(null);
    setSaving(true);
    try {
      await onSave(person.id, value);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.');
    } finally {
      setSaving(false);
    }
  }

  function submit() {
    const r = parseAgeAtDeath(text, e, startTaxYear);
    if ('error' in r) setError(r.error);
    else void save(r.age);
  }

  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(ev) => {
        ev.preventDefault();
        submit();
      }}
    >
      <div className="space-y-1">
        <Label htmlFor={inputId} className="text-xs text-ink-muted">
          Age at death for {name}
        </Label>
        <Input
          id={inputId}
          inputMode="numeric"
          className="w-24"
          placeholder={ons ? String(ons.ageAtDeath) : undefined}
          value={text}
          disabled={!person.dateOfBirth || saving}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${inputId}-error` : undefined}
          onChange={(ev) => setText(ev.target.value)}
        />
      </div>
      <Button type="submit" size="sm" disabled={!person.dateOfBirth || saving} aria-label={`Save age at death for ${name}`}>
        Save
      </Button>
      {override != null && (
        <Button type="button" variant="secondary" size="sm" disabled={saving} onClick={() => void save(null)} aria-label={`Use ONS default for ${name}`}>
          Use ONS default
        </Button>
      )}
      {error && (
        <p id={`${inputId}-error`} className="basis-full text-sm text-danger">
          {error}
        </p>
      )}
    </form>
  );
}
