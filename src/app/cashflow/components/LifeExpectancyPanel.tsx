import { useState } from 'react';
import { ONS_COHORT_SOURCE, deathTaxYear, taxYearLabel } from '@calc/core/cashflow';
import { Button, Input, Label } from '../../kit';
import { formatDate } from '../../format';
import { SEX_LABELS } from '../labels';
import { parseAgeAtDeath, type LifeExpectancy } from '../lifeExpectancy';
import { Section } from './Section';

interface Props {
  startTaxYear: number;
  /** Clients only. */
  expectancies: LifeExpectancy[];
  /** Saves an override (a number) or clears it (null). */
  onSave: (personId: string, ageAtDeath: number | null) => Promise<void>;
}

/** Each client's age at death for this case: the ONS default, or the adviser's override. */
export function LifeExpectancyPanel({ startTaxYear, expectancies, onSave }: Props) {
  return (
    <Section title="Life expectancy" isEmpty={expectancies.length === 0} empty="Add a client to the household to model their lifetime.">
      <ul className="divide-y divide-line-soft">
        {expectancies.map((e) => (
          // keyed on the saved value, so the box resets after a save or reset
          <PersonRow key={`${e.person.id}:${e.override ?? ''}`} e={e} startTaxYear={startTaxYear} onSave={onSave} />
        ))}
      </ul>
      <p className="px-6 pt-2 pb-3 text-xs text-ink-muted">
        Default: {' '}
        <a href={ONS_COHORT_SOURCE.url} target="_blank" rel="noreferrer" className="underline underline-offset-4">
          Office for National Statistics, {ONS_COHORT_SOURCE.title}
        </a>
        , {ONS_COHORT_SOURCE.edition} (published {formatDate(ONS_COHORT_SOURCE.published)}). Expectation at the exact age on the
        valuation date, rounded to the nearest whole age. Each person is assumed to die in the tax year in which they reach that age.
      </p>
    </Section>
  );
}

function PersonRow({ e, startTaxYear, onSave }: { e: LifeExpectancy; startTaxYear: number; onSave: Props['onSave'] }) {
  const { person, ons, override } = e;
  const name = person.firstName;
  const missing = !person.dateOfBirth
    ? `Add ${name}’s date of birth to work out ages and life expectancy.`
    : !person.sex
      ? `Add ${name}’s sex to see the ONS figure.`
      : null;

  return (
    <li aria-label={name} className="flex flex-wrap items-start justify-between gap-4 px-6 py-3 text-sm">
      <div className="space-y-0.5">
        <p className="font-medium text-ink">{name}</p>
        <p className="text-ink-muted">
          {[person.dateOfBirth && `Born ${formatDate(person.dateOfBirth)}`, person.sex && SEX_LABELS[person.sex]].filter(Boolean).join(' · ') || 'No date of birth or sex'}
        </p>
        {ons && (
          <p className="text-ink">
            <span>ONS: age {ons.ageAtDeath}</span>
            <span className="text-ink-muted">
              {' '}
              ({ons.exactAge.toFixed(1)} now + {ons.expectation.toFixed(1)} years)
            </span>
          </p>
        )}
        {override != null && <p className="font-medium text-ink">Override: age {override}</p>}
        {e.ageAtDeath != null && person.dateOfBirth && (
          <p className="text-ink-muted">Final year modelled: {taxYearLabel(deathTaxYear(person.dateOfBirth, e.ageAtDeath))}</p>
        )}
        {missing && <p className="text-warn">{missing}</p>}
        {override != null && e.minAge != null && override < e.minAge && (
          <p className="text-warn">This is before the first projected year. Enter {e.minAge} or more.</p>
        )}
      </div>
      <AgeAtDeathForm e={e} startTaxYear={startTaxYear} onSave={onSave} />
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
