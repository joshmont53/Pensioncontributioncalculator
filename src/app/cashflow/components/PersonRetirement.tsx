import { useState, type FormEvent } from 'react';
import {
  RetirementAgeSaveSchema, addYears,
  type IncomeWithDetails, type Person, type RetirementAgeSave, type Scenario, type ScenarioRetirementAge,
} from '@calc/core/cashflow';
import { FormDialog, SubCard, SubForm, type SubCardItem } from '../../kit';
import { cn } from '../../components/ui/utils';
import { toRepositoryError } from '../data/errors';
import { fieldErrors } from '../formHelpers';
import { INCOME_TYPE_LABELS } from '../labels';
import { ageInScenario, lastYearText } from '../retirement';
import { PanelInput } from './panelFields';

const whole = (t: string) => (t.trim() === '' ? null : /^\d+$/.test(t.trim()) ? Number(t) : Number.NaN);

interface Props {
  person: Person;
  /** The case's scenarios that aren't archived, Base first. */
  scenarios: Pick<Scenario, 'id' | 'name' | 'isBase'>[];
  /** The scenario open in the workspace: its tab is shown first. */
  scenarioId: string;
  /** Every scenario's ages in the case. */
  ages: ScenarioRetirementAge[];
  /** The case's incomes: the person's that end at retirement are named. */
  incomes: IncomeWithDetails[];
  onSet: (scenarioId: string, input: RetirementAgeSave) => Promise<void>;
}

/**
 * "Retirement in each scenario" on a client (FAT-199; board RetirePeople): their planned retirement age, a tab per
 * scenario. Base holds the default; another scenario uses it until it sets its own (Use Base takes that away).
 */
export function PersonRetirement({ person, scenarios, scenarioId, ages, incomes, onSet }: Props) {
  const [sel, setSel] = useState(scenarios.some((s) => s.id === scenarioId) ? scenarioId : scenarios[0]?.id ?? '');
  const [editing, setEditing] = useState(false);
  const [copying, setCopying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scenario = scenarios.find((s) => s.id === sel);
  if (!scenario) return null;
  const baseId = scenarios.find((s) => s.isBase)?.id ?? null;
  const ctx = { ages, scenarioId: sel, baseScenarioId: baseId };
  const here = ageInScenario(ctx, person.id);
  const baseAge = baseId ? ageInScenario(ctx, person.id, baseId) : null;
  const first = person.firstName;

  async function act(fn: () => Promise<void>) {
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(toRepositoryError(e).message);
    }
  }

  const items: SubCardItem[] = [];
  if (here) {
    const last = lastYearText(person.dateOfBirth, here.age);
    const copy = { label: 'Copy to another scenario', ariaLabel: `Copy ${first}’s retirement age to another scenario`, onClick: () => { setError(null); setCopying(true); } };
    if (here.from === 'base' && !scenario.isBase) {
      items.push({ key: 'age', text: `Retires at ${here.age}, as in Base${last ? ` · ${last}` : ''}` });
    } else {
      const was = !scenario.isBase && baseAge ? ` (Base: ${baseAge.age})` : '';
      items.push({
        key: 'age',
        text: `Retires at ${here.age}${last ? ` · ${last}` : ''}${was}`,
        editLabel: `Edit ${first}’s retirement age in ${scenario.name}`,
        onEdit: () => setEditing(true),
        actions: scenario.isBase ? [copy] : [
          { label: 'Use Base', ariaLabel: `Use Base’s retirement age in ${scenario.name}`, onClick: () => act(() => onSet(scenario.id, { personId: person.id, retirementAge: null })) },
          copy,
        ],
      });
    }
  }
  const usedBy = incomes.filter((i) => i.personId === person.id && i.endAtRetirement).map((i) => i.description ?? INCOME_TYPE_LABELS[i.incomeType]);
  const note = `Incomes set to end “At retirement” stop here, and the pension contributions and protection through those jobs stop with them.${usedBy.length ? ` Used by: ${usedBy.join(', ')}.` : ''}`;

  return (
    <SubCard
      title="Retirement in each scenario"
      note={note}
      addLabel={scenario.isBase ? 'Change' : 'Set for this scenario'}
      adding={editing}
      onAdd={() => setEditing(!editing)}
      scenarios={scenarios}
      scenarioId={sel}
      onScenario={(id) => { setSel(id); setEditing(false); setError(null); }}
      items={items}
      empty={`None in ${scenario.name}.`}
      form={editing && (
        <AgeForm
          key={sel} person={person} scenario={scenario} age={here?.from === 'scenario' || scenario.isBase ? here?.age ?? null : null}
          onSave={(age) => onSet(scenario.id, { personId: person.id, retirementAge: age })} onDone={() => setEditing(false)}
        />
      )}
    >
      {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
      {copying && here && (
        <CopyDialog
          person={person} age={here.age} from={scenario} scenarios={scenarios.filter((s) => s.id !== scenario.id)}
          onClose={() => setCopying(false)}
          onCopy={async (to) => { await onSet(to.id, { personId: person.id, retirementAge: here.age }); setCopying(false); }}
        />
      )}
    </SubCard>
  );
}

function AgeForm({ person, scenario, age, onSave, onDone }: {
  person: Person; scenario: Pick<Scenario, 'id' | 'name' | 'isBase'>; age: number | null; onSave: (age: number | null) => Promise<void>; onDone: () => void;
}) {
  const [value, setValue] = useState(age == null ? '' : String(age));
  const [errors, setErrors] = useState<{ retirementAge?: string }>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const typed = whole(value);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const r = RetirementAgeSaveSchema.safeParse({ personId: person.id, retirementAge: typed });
    setErrors(r.success ? {} : fieldErrors<'retirementAge'>(r.error.issues));
    if (!r.success) return;
    setError(null);
    setSaving(true);
    try {
      await onSave(r.data.retirementAge);
      onDone();
    } catch (err) {
      setError(toRepositoryError(err).message);
    } finally {
      setSaving(false);
    }
  }

  // "Ann is 58 on 6 April 2039, so her last working tax year is 2038/39."
  const shown = typed != null && Number.isInteger(typed) && person.dateOfBirth ? typed : null;
  const at = shown != null && person.dateOfBirth ? firstAprilAged(person.dateOfBirth, shown) : null;
  const sixth = at != null ? `6 April ${at}` : null;
  return (
    <SubForm label={`${scenario.name}: ${person.firstName}’s retirement age`} onSubmit={submit} onCancel={onDone} saving={saving}>
      <div className="grid gap-3 sm:grid-cols-2">
        <PanelInput
          id="retirement-age" label="Retires at (age)" kind="num" optional value={value} onChange={setValue} error={errors.retirementAge}
          hint={scenario.isBase ? 'Whole years. Leave blank for no retirement age.' : 'Whole years. Leave blank to use Base’s.'}
        />
      </div>
      <p className="rounded-lg bg-surface px-2.5 py-2 text-[12.5px] leading-snug text-ink-2">
        {shown != null && sixth
          ? `Ages are taken on 6 April, as everywhere else. ${person.firstName} is ${shown} on ${sixth}, so ${pronoun(person)} last working tax year is ${lastYearText(person.dateOfBirth, shown)!.replace('last working tax year ', '')}.`
          : 'Ages are taken on 6 April, as everywhere else.'}
      </p>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </SubForm>
  );
}

/** The first 6 April on which someone is `age`: the year it falls in. */
function firstAprilAged(dateOfBirth: string, age: number): number {
  const birthday = addYears(dateOfBirth, age);
  const y = Number(birthday.slice(0, 4)); // not-config: date part
  return birthday.slice(5) <= '04-06' ? y : y + 1; // not-config: 6 April, the start of the tax year
}

/** "her" or "his" from the record's sex; "their" otherwise. */
const pronoun = (p: Person) => (p.sex === 'female' ? 'her' : p.sex === 'male' ? 'his' : 'their');

function CopyDialog({ person, age, from, scenarios, onClose, onCopy }: {
  person: Person; age: number; from: Pick<Scenario, 'name'>; scenarios: Pick<Scenario, 'id' | 'name' | 'isBase'>[];
  onClose: () => void; onCopy: (to: Pick<Scenario, 'id' | 'name'>) => Promise<void>;
}) {
  const [to, setTo] = useState<string | null>(scenarios[0]?.id ?? null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const target = scenarios.find((s) => s.id === to);
    if (!target) {
      setError('Choose a scenario to copy it to');
      return;
    }
    setSaving(true);
    try {
      await onCopy(target);
    } catch (err) {
      setError(toRepositoryError(err).message);
      setSaving(false);
    }
  }

  return (
    <FormDialog
      open onOpenChange={(o) => !o && onClose()} title="Copy to another scenario" onSubmit={submit} saving={saving} submitLabel="Copy retirement age"
      description={`${person.firstName} retires at ${age} in ${from.name}. The copy is separate: changing one doesn’t change the other.`}
    >
      {scenarios.length === 0 ? <p className="text-sm text-ink-muted">There’s no other scenario in this case yet.</p> : (
        <div role="group" aria-label="Scenario to copy it to" className="grid gap-1.5">
          {scenarios.map((s) => (
            <button
              key={s.id} type="button" aria-pressed={to === s.id} onClick={() => setTo(s.id)}
              className={cn('flex justify-between gap-3 rounded-[10px] border px-2.5 py-2 text-left text-[13.5px] text-ink', to === s.id ? 'border-brand bg-brand-soft' : 'border-line bg-surface')}
            >
              <span className="font-medium">{s.name}</span>
            </button>
          ))}
        </div>
      )}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </FormDialog>
  );
}

