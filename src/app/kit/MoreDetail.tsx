import { useId, useState, type ReactNode } from 'react';

/**
 * Advanced fields, folded away until asked for (FAT-184): "More detail ▾".
 * The fields stay mounted while folded, so nothing typed is lost.
 */
export function MoreDetail({ title = 'More detail', defaultOpen = false, children }: { title?: string; defaultOpen?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  return (
    <section className="mt-6 border-t border-line pt-4">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
        className="text-sm font-medium text-ink outline-none hover:text-brand focus-visible:ring-[3px] focus-visible:ring-brand/30"
      >
        {title} <span aria-hidden="true">{open ? '▴' : '▾'}</span>
      </button>
      <div id={id} hidden={!open} className="mt-3">{children}</div>
    </section>
  );
}
