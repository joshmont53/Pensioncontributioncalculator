import { Fragment } from 'react';
import { cn } from '../components/ui/utils';

export interface TypeTile<T extends string> { value: T; label: string; description?: string; group?: string }

/**
 * "What are you adding?": the choice of record type at the top of the panel
 * in add mode (FAT-184). Options with a `group` are shown under its heading.
 */
export function TypeTiles<T extends string>({
  label = 'What are you adding?', options, value, onChange,
}: { label?: string; options: TypeTile<T>[]; value: T | null; onChange: (v: T) => void }) {
  const groups = [...new Set(options.map((o) => o.group ?? ''))];
  return (
    <div role="group" aria-label={label} className="mb-6">
      <p className="mb-2 text-sm font-medium text-ink">{label}</p>
      {groups.map((g) => (
        <Fragment key={g}>
          {g && <p className="mt-3 mb-1.5 text-xs font-semibold uppercase tracking-[0.06em] text-ink-muted">{g}</p>}
          <div className="grid grid-cols-2 gap-2">
            {options.filter((o) => (o.group ?? '') === g).map((o) => {
              const on = o.value === value;
              return (
                <button
                  key={o.value}
                  type="button"
                  aria-pressed={on}
                  onClick={() => onChange(o.value)}
                  className={cn(
                    'rounded-lg border px-3 py-2.5 text-left outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-brand/30',
                    on ? 'border-ink bg-surface-muted' : 'border-line bg-surface hover:border-ink-muted',
                  )}
                >
                  <span className="block text-sm font-medium text-ink">{o.label}</span>
                  {o.description && <span className="mt-0.5 block text-xs text-ink-muted">{o.description}</span>}
                </button>
              );
            })}
          </div>
        </Fragment>
      ))}
    </div>
  );
}
