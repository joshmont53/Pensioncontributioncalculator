import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { cn } from '../components/ui/utils';

const tabClass = (on: boolean) => cn(
  '-mb-px inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm whitespace-nowrap outline-none focus-visible:ring-[3px] focus-visible:ring-brand/30',
  on ? 'border-brand font-medium text-ink' : 'border-transparent text-ink-muted hover:text-ink',
);

export interface TabLinkItem { key: string; to: string; label: ReactNode; current: boolean }

/** Tabs that are pages (each has its own address): a nav of links, the current one marked. */
export function TabLinks({ label, items, className }: { label: string; items: TabLinkItem[]; className?: string }) {
  return (
    <nav aria-label={label} className={cn('flex flex-wrap gap-1 border-b border-line', className)}>
      {items.map((t) => (
        <Link key={t.key} to={t.to} aria-current={t.current ? 'page' : undefined} className={tabClass(t.current)}>{t.label}</Link>
      ))}
    </nav>
  );
}

export interface TabItem<T extends string> { id: T; label: ReactNode }

/** The ids TabList gives a tab and its panel when it has an `idPrefix`. */
export const tabIds = (idPrefix: string, id: string) => ({ tab: `${idPrefix}-tab-${id}`, panel: `${idPrefix}-panel-${id}` });

/**
 * Tabs within one page: a tablist; the caller renders the matching
 * role="tabpanel". With `idPrefix`, each tab gets an id and aria-controls
 * from tabIds, so the panel can point back at it.
 */
export function TabList<T extends string>({
  label, tabs, value, onChange, className, idPrefix,
}: { label: string; tabs: TabItem<T>[]; value: T; onChange: (id: T) => void; className?: string; idPrefix?: string }) {
  return (
    <div role="tablist" aria-label={label} className={cn('flex flex-wrap gap-1 border-b border-line', className)}>
      {tabs.map((t) => (
        <button
          key={t.id} type="button" role="tab" aria-selected={t.id === value} onClick={() => onChange(t.id)} className={tabClass(t.id === value)}
          id={idPrefix ? tabIds(idPrefix, t.id).tab : undefined} aria-controls={idPrefix ? tabIds(idPrefix, t.id).panel : undefined}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}
