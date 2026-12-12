import type { ReactNode } from 'react';

/**
 * The top of a full workspace page (FAT-184): the page heading, a line on
 * what it holds, and its actions on the right (e.g. "Import from a
 * fact-find" and Add).
 */
export function PageHeader({ title, description, actions, id }: { id?: string; title: ReactNode; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0">
        <h1 id={id} className="text-[26px] font-semibold tracking-[-0.02em] text-ink">{title}</h1>
        {description && <p className="mt-1 max-w-[720px] text-sm text-ink-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
