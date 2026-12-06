import { useEffect, useState, type FormEvent } from 'react';
import { ClientCreateSchema, type Client, type ClientCreate } from '@calc/core/cashflow';
import { Button, Input, Label, Textarea, FormDialog } from '../../kit';
import { toRepositoryError } from '../data/errors';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Present when editing. */
  client?: Client;
  /** Saves the validated values; throw to show an error and keep the dialog open. */
  onSave: (values: ClientCreate) => Promise<void>;
}

type Fields = { name: string; adviserReference: string; notes: string };

const fromClient = (c?: Client): Fields => ({
  name: c?.name ?? '',
  adviserReference: c?.adviserReference ?? '',
  notes: c?.notes ?? '',
});

/** Create or edit a client (household). Uses the same Zod rules as the repository. */
export function ClientFormDialog({ open, onOpenChange, client, onSave }: Props) {
  const [fields, setFields] = useState<Fields>(fromClient(client));
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<keyof Fields, string>>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Start fresh each time the dialog opens.
  useEffect(() => {
    if (open) {
      setFields(fromClient(client));
      setFieldErrors({});
      setError(null);
    }
  }, [open, client]);

  const set = (k: keyof Fields) => (e: { target: { value: string } }) => setFields((f) => ({ ...f, [k]: e.target.value }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    const parsed = ClientCreateSchema.safeParse(fields);
    if (!parsed.success) {
      const errs: Partial<Record<keyof Fields, string>> = {};
      for (const issue of parsed.error.issues) errs[issue.path[0] as keyof Fields] ??= issue.message;
      setFieldErrors(errs);
      return;
    }
    setFieldErrors({});
    setError(null);
    setSaving(true);
    try {
      await onSave(parsed.data);
      onOpenChange(false);
    } catch (err) {
      setError(toRepositoryError(err).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={client ? 'Edit client' : 'New client'}
      description="A household, e.g. “Mr & Mrs Smith”. People are added on the client page."
      onSubmit={submit}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? 'Saving…' : client ? 'Save changes' : 'Create client'}
          </Button>
        </>
      }
    >
      <div className="space-y-2">
        <Label htmlFor="client-name">Name</Label>
        <Input
          id="client-name"
          value={fields.name}
          onChange={set('name')}
          aria-invalid={Boolean(fieldErrors.name)}
          aria-describedby={fieldErrors.name ? 'client-name-error' : undefined}
          autoFocus
        />
        {fieldErrors.name && (
          <p id="client-name-error" className="text-sm text-danger">
            {fieldErrors.name}
          </p>
        )}
      </div>

      <div className="space-y-2">
        <Label htmlFor="client-reference">Adviser reference (optional)</Label>
        <Input id="client-reference" value={fields.adviserReference} onChange={set('adviserReference')} />
      </div>

      <div className="space-y-2">
        <Label htmlFor="client-notes">Notes (optional)</Label>
        <Textarea id="client-notes" value={fields.notes} onChange={set('notes')} rows={3} />
      </div>

      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </FormDialog>
  );
}
