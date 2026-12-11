import { useId, type ReactNode } from 'react';
import { cn } from '../components/ui/utils';

/**
 * One group on a facts page (FAT-184, restyled as the boards in FAT-186), e.g. "Clients": its name in small
 * capitals with its total on the right, a line under, then its records.
 */
export function RecordGroup({ title, total, children }: { title: string; total?: ReactNode; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="mt-5">
      <div className="flex items-baseline justify-between gap-2.5 border-b border-line-soft pb-2">
        <h2 id={id} className="text-xs font-semibold uppercase tracking-[0.06em] text-ink-3">{title}</h2>
        {total != null && <span className="text-xs font-medium tabular-nums text-ink-3">{total}</span>}
      </div>
      <div className="-mx-3">{children}</div>
    </section>
  );
}

/** A record in a group: the whole row is one button that opens it, its value on the right. */
export function RecordRow({
  title, sub, tags, value, onSelect, selected = false, label,
}: { label?: string; title: ReactNode; sub?: ReactNode; tags?: string[]; value?: ReactNode; onSelect: () => void; selected?: boolean }) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-label={label}
      aria-current={selected ? 'true' : undefined}
      className={cn(
        'mt-1.5 flex w-full items-start justify-between gap-3.5 rounded-[10px] border p-3 text-left outline-none transition-colors hover:bg-surface-muted focus-visible:ring-[3px] focus-visible:ring-brand/30',
        selected ? 'border-row-selected-line bg-row-selected' : 'border-transparent',
      )}
    >
      <span className="min-w-0">
        <span className="block text-[14.5px] font-medium text-ink">{title}</span>
        {sub && <span className="mt-0.5 block text-[13px] text-ink-muted">{sub}</span>}
        {tags && tags.length > 0 && (
          <span className="mt-1.5 flex flex-wrap gap-1.5">
            {tags.map((t) => <span key={t} className="rounded-md bg-surface-sunken px-2 py-0.5 text-xs text-ink-2">{t}</span>)}
          </span>
        )}
      </span>
      {value != null && value !== '' && <span className="shrink-0 text-[15px] font-semibold whitespace-nowrap tabular-nums text-ink">{value}</span>}
    </button>
  );
}
