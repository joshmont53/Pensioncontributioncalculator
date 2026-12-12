import { useId, useState, type ReactNode } from 'react';

/**
 * One section of a record panel's form (the facts boards, FAT-186): a line above, its title, a note, and its fields.
 * With `more`, it's folded behind "More detail ▾" in its header; the fields stay mounted, so nothing typed is lost.
 * `forceOpen` unfolds it, e.g. when a field inside has an error.
 */
export function PanelSection({ title, note, more = false, forceOpen = false, children }: {
  title: string; note?: ReactNode; more?: boolean; forceOpen?: boolean; children: ReactNode;
}) {
  const [open, setOpen] = useState(!more);
  const id = useId();
  const shown = open || forceOpen;
  return (
    <section aria-labelledby={`${id}-title`} className="border-t border-line-soft pt-3.5 pb-1.5">
      <div className="flex items-center justify-between gap-2.5">
        <h3 id={`${id}-title`} className="text-sm font-semibold text-ink">{title}</h3>
        {more && (
          <button
            type="button" aria-expanded={shown} aria-controls={id} onClick={() => setOpen(!shown)}
            className="text-[13px] text-brand outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-brand/30"
          >
            {shown ? 'Hide ▴' : 'More detail ▾'}
          </button>
        )}
      </div>
      {note && <p className="mt-1 text-[12.5px] text-ink-muted">{note}</p>}
      <div id={id} hidden={!shown} className="mt-3">{children}</div>
    </section>
  );
}
