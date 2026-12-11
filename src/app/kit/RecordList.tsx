import { useId, type ReactNode } from 'react';
import { cn } from '../components/ui/utils';
import { Badge } from './Badge';
import { cardClass } from './Card';

/**
 * One group on a facts page (FAT-184), e.g. "Employment": a named section,
 * its total on the right, and its records below.
 */
export function RecordGroup({ title, total, children }: { title: string; total?: ReactNode; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="mb-6">
      <div className="mb-2 flex items-baseline justify-between gap-3 px-1">
        <h2 id={id} className="text-xs font-semibold uppercase tracking-[0.06em] text-ink-muted">{title}</h2>
        {total != null && <span className="text-sm font-medium tabular-nums text-ink">{total}</span>}
      </div>
      <div className={cn(cardClass, 'divide-y divide-line overflow-hidden')}>{children}</div>
    </section>
  );
}

/** A record in a group: the whole row is one button that opens it. */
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
        'flex w-full items-start justify-between gap-4 px-4 py-3 text-left outline-none transition-colors hover:bg-surface-muted focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-brand/30',
        selected && 'bg-surface-muted',
      )}
    >
      <span className="min-w-0">
        <span className="block text-sm font-medium text-ink">{title}</span>
        {sub && <span className="mt-0.5 block text-[13px] text-ink-muted">{sub}</span>}
        {tags && tags.length > 0 && (
          <span className="mt-1.5 flex flex-wrap gap-1">{tags.map((t) => <Badge key={t} tone="outline">{t}</Badge>)}</span>
        )}
      </span>
      {value != null && <span className="shrink-0 text-sm font-medium tabular-nums text-ink">{value}</span>}
    </button>
  );
}
