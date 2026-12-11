import type { FormEvent, ReactNode } from 'react';
import { Button } from './Button';

/**
 * A form that opens in place, under the row it edits.
 * Save and Cancel sit at the bottom; `extra` adds e.g. Archive or Delete on the right.
 * With `formId` it sits in a RecordPanel instead (FAT-186): no buttons of its
 * own, and the panel's Save submits it by id. A submit while saving is ignored.
 */
export function InlineForm({
  label, onSubmit, onCancel, children, saving = false, submitLabel, extra, formId,
}: {
  /** Names the form for screen readers, e.g. "Edit Ann Smith". */
  label: string;
  onSubmit: (e: FormEvent) => void;
  onCancel: () => void;
  children: ReactNode;
  saving?: boolean;
  submitLabel: ReactNode;
  extra?: ReactNode;
  /** Submitted by the RecordPanel footer's Save. */
  formId?: string;
}) {
  const submit = (e: FormEvent) => {
    if (saving) {
      e.preventDefault();
      return;
    }
    onSubmit(e);
  };
  if (formId) {
    return (
      <form id={formId} aria-label={label} onSubmit={submit} noValidate className="space-y-4">
        {children}
      </form>
    );
  }
  return (
    <form aria-label={label} onSubmit={submit} noValidate className="space-y-4 border-t border-line p-4">
      {children}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <Button type="submit" size="sm" disabled={saving}>{saving ? 'Saving…' : submitLabel}</Button>
        <Button type="button" size="sm" variant="secondary" onClick={onCancel} disabled={saving}>Cancel</Button>
        {extra && <div className="ml-auto flex gap-2">{extra}</div>}
      </div>
    </form>
  );
}
