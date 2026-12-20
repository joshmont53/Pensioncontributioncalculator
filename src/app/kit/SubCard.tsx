import { useId, type FormEvent, type ReactNode } from 'react';
import { cn } from '../components/ui/utils';
import { Button } from './Button';

/** One of an item's links after Edit, e.g. "Use Base" or "Copy to another scenario" (FAT-199). */
export interface SubCardAction { label: string; ariaLabel?: string; onClick: () => void }
/** An item; without `onEdit` it's a line of text with no Edit (e.g. a prompt for what could be linked). */
export interface SubCardItem { key: string; text: ReactNode; editLabel?: string; onEdit?: () => void; actions?: SubCardAction[] }

/**
 * What hangs off a saved record, on its panel (FAT-187; boards FactPensions, FactContributions, FactPeople): a bordered
 * card with its title and an add button (it reads "Close" while adding), an optional note, optional scenario pills,
 * the items each with "Edit", and the inline form in a grey box (`form`). `children` follows, e.g. an error or a
 * confirmation dialog.
 */
export function SubCard({
  title, note, addLabel = 'Add', onAdd, adding = false, addDisabled = false, scenarios, scenarioId, onScenario, items, empty, form, children,
}: {
  title: string;
  note?: ReactNode;
  addLabel?: string;
  onAdd?: () => void;
  adding?: boolean;
  addDisabled?: boolean;
  scenarios?: { id: string; name: string }[];
  scenarioId?: string;
  onScenario?: (id: string) => void;
  items: SubCardItem[];
  empty: string;
  form?: ReactNode;
  children?: ReactNode;
}) {
  const id = useId();
  return (
    <section aria-labelledby={`${id}-title`} className="mt-4 rounded-xl border border-line px-4 py-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <h3 id={`${id}-title`} className="text-sm font-semibold text-ink">{title}</h3>
        {onAdd && (
          <Button type="button" variant="secondary" size="sm" className="text-brand" disabled={addDisabled} onClick={onAdd}>
            {adding ? 'Close' : addLabel}
          </Button>
        )}
      </div>
      {note && <p className="mt-1 text-[12.5px] text-ink-muted">{note}</p>}
      {scenarios && scenarios.length > 0 && (
        <div role="group" aria-label="Scenario" className="mt-2.5 flex flex-wrap gap-1">
          {scenarios.map((s) => {
            const on = s.id === scenarioId;
            return (
              <button
                key={s.id} type="button" aria-pressed={on} onClick={() => onScenario?.(s.id)}
                className={cn(
                  'rounded-full border px-2.5 py-1 text-xs outline-none focus-visible:ring-[3px] focus-visible:ring-brand/30',
                  on ? 'border-ink bg-ink text-white' : 'border-line-strong bg-surface text-ink-2 hover:bg-surface-muted',
                )}
              >
                {s.name}
              </button>
            );
          })}
        </div>
      )}
      <ul className="mt-2">
        {items.map((x) => (
          <li key={x.key} className="flex items-center justify-between gap-2.5 border-b border-line-soft py-[7px] text-[13px]">
            <span className="text-ink">{x.text}</span>
            {(x.onEdit || x.actions?.length) && (
              <span className="flex gap-3 whitespace-nowrap">
                {x.onEdit && <button type="button" onClick={x.onEdit} aria-label={x.editLabel} className="text-brand hover:underline">Edit</button>}
                {x.actions?.map((a) => <button key={a.label} type="button" onClick={a.onClick} aria-label={a.ariaLabel} className="text-brand hover:underline">{a.label}</button>)}
              </span>
            )}
          </li>
        ))}
      </ul>
      {items.length === 0 && <p className="mt-2 text-[13px] text-ink-muted">{empty}</p>}
      {form && <div className="mt-3 rounded-[10px] bg-surface-muted p-3">{form}</div>}
      {children}
    </section>
  );
}

/**
 * The inline form in a sub-card's grey box, as on the boards: its fields, then Save and Cancel, and Delete on the
 * right when it edits a saved item. A submit while saving is ignored.
 */
export function SubForm({ label, onSubmit, onCancel, saving = false, onDelete, deleteLabel = 'Delete', children }: {
  label: string;
  onSubmit: (e: FormEvent) => void;
  onCancel: () => void;
  saving?: boolean;
  onDelete?: () => void;
  deleteLabel?: string;
  children: ReactNode;
}) {
  const submit = (e: FormEvent) => {
    if (saving) {
      e.preventDefault();
      return;
    }
    onSubmit(e);
  };
  return (
    <form aria-label={label} noValidate onSubmit={submit} className="space-y-3">
      {children}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <Button type="submit" size="sm" disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button>
        <Button type="button" size="sm" variant="secondary" onClick={onCancel} disabled={saving}>Cancel</Button>
        {onDelete && (
          <Button type="button" size="sm" variant="secondary" className="ml-auto border-danger-line text-danger" onClick={onDelete} disabled={saving}>{deleteLabel}</Button>
        )}
      </div>
    </form>
  );
}
