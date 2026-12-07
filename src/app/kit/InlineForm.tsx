import type { FormEvent, ReactNode } from 'react';
import { Button } from './Button';

/**
 * A form that opens in place, under the row it edits (the slide-over panels).
 * Save and Cancel sit at the bottom; `extra` adds e.g. Archive or Delete on the right.
 */
export function InlineForm({
  label, onSubmit, onCancel, children, saving = false, submitLabel, extra,
}: {
  /** Names the form for screen readers, e.g. "Edit Ann Smith". */
  label: string;
  onSubmit: (e: FormEvent) => void;
  onCancel: () => void;
  children: ReactNode;
  saving?: boolean;
  submitLabel: ReactNode;
  extra?: ReactNode;
}) {
  return (
    <form aria-label={label} onSubmit={onSubmit} noValidate className="space-y-4 border-t border-line p-4">
      {children}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <Button type="submit" size="sm" disabled={saving}>{saving ? 'Saving…' : submitLabel}</Button>
        <Button type="button" size="sm" variant="secondary" onClick={onCancel} disabled={saving}>Cancel</Button>
        {extra && <div className="ml-auto flex gap-2">{extra}</div>}
      </div>
    </form>
  );
}
