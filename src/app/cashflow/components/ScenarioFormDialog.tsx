import { useEffect, useState, type FormEvent } from 'react';
import { ScenarioDuplicateSchema, type Scenario } from '@calc/core/cashflow';
import { Button } from '../../components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '../../components/ui/dialog';
import { Input } from '../../components/ui/input';
import { Textarea } from '../../components/ui/textarea';
import { toRepositoryError } from '../data/errors';
import { invalid } from '../formHelpers';
import { scenarioNameTaken, suggestDuplicateName } from '../scenarios';
import { Field } from './form';

export type ScenarioFormMode = 'create' | 'edit' | 'duplicate';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: ScenarioFormMode;
  /** The scenario being edited, or the source of a duplicate. */
  scenario?: Scenario;
  /** All the case's scenarios, for the unique-name check. */
  scenarios: Scenario[];
  /** Saves; throw to show the error and keep the dialog open. */
  onSave: (values: { name: string; description: string | null }) => Promise<void>;
}

const TEXT: Record<ScenarioFormMode, { title: (s?: Scenario) => string; description: string; submit: string }> = {
  create: {
    title: () => 'New scenario',
    description: 'A scenario is a set of decisions (e.g. retire at 60) applied to the case’s facts.',
    submit: 'Create scenario',
  },
  edit: { title: (s) => `Edit ${s?.name ?? 'scenario'}`, description: 'Rename the scenario or change its description.', submit: 'Save changes' },
  duplicate: {
    title: (s) => `Duplicate ${s?.name ?? 'scenario'}`,
    description: 'Copies the scenario and its decisions. The copy is never the base, and changing it never changes the original.',
    submit: 'Duplicate',
  },
};

/** Create, rename or duplicate a scenario. Names are unique within the case. */
export function ScenarioFormDialog({ open, onOpenChange, mode, scenario, scenarios, onSave }: Props) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(mode === 'edit' ? (scenario?.name ?? '') : mode === 'duplicate' && scenario ? suggestDuplicateName(scenario.name, scenarios) : '');
    setDescription(mode === 'edit' ? (scenario?.description ?? '') : '');
    setNameError(null);
    setError(null);
  }, [open, mode, scenario, scenarios]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const parsed = ScenarioDuplicateSchema.safeParse({ name });
    if (!parsed.success) {
      setNameError(parsed.error.issues[0].message);
      return;
    }
    if (scenarioNameTaken(parsed.data.name, scenarios, mode === 'edit' ? scenario?.id : undefined)) {
      setNameError('This case already has a scenario with that name.');
      return;
    }
    setNameError(null);
    setError(null);
    setSaving(true);
    try {
      await onSave({ name: parsed.data.name, description: description.trim() || null });
      onOpenChange(false);
    } catch (err) {
      setError(toRepositoryError(err).message);
    } finally {
      setSaving(false);
    }
  }

  const text = TEXT[mode];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={submit} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>{text.title(scenario)}</DialogTitle>
            <DialogDescription>{text.description}</DialogDescription>
          </DialogHeader>

          <Field id="scenario-name" label="Scenario name" error={nameError ?? undefined}>
            <Input id="scenario-name" value={name} onChange={(e) => setName(e.target.value)} autoFocus {...invalid('scenario-name', nameError ?? undefined)} />
          </Field>

          {mode !== 'duplicate' && (
            <Field id="scenario-description" label="Description (optional)">
              <Textarea id="scenario-description" value={description} onChange={(e) => setDescription(e.target.value)} rows={2} />
            </Field>
          )}

          {error && (
            <p role="alert" className="text-sm text-red-700">
              {error}
            </p>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Saving…' : text.submit}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
