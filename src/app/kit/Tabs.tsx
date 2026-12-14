import { Fragment, type ReactNode } from 'react';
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
 * from tabIds, so the panel can point back at it. `after` puts something under a
 * tab in a vertical list, such as a link to a page of its own.
 */
export function TabList<T extends string>({
  label, tabs, value, onChange, className, idPrefix, orientation = 'horizontal', after,
}: { label: string; tabs: TabItem<T>[]; value: T; onChange: (id: T) => void; className?: string; idPrefix?: string; orientation?: 'horizontal' | 'vertical'; after?: Partial<Record<T, ReactNode>> }) {
  const vertical = orientation === 'vertical';
  return (
    <div
      role="tablist" aria-label={label} aria-orientation={vertical ? 'vertical' : undefined}
      className={cn(vertical ? 'flex flex-col gap-0.5' : 'flex flex-wrap gap-1 border-b border-line', className)}
    >
      {tabs.map((t) => (
        <Fragment key={t.id}>
          <button
            type="button" role="tab" aria-selected={t.id === value} onClick={() => onChange(t.id)}
            className={vertical ? sideTabClass(t.id === value) : tabClass(t.id === value)}
            id={idPrefix ? tabIds(idPrefix, t.id).tab : undefined} aria-controls={idPrefix ? tabIds(idPrefix, t.id).panel : undefined}
          >
            {t.label}
          </button>
          {after?.[t.id]}
        </Fragment>
      ))}
    </div>
  );
}

/** A tab in a vertical list (Settings, FAT-113): the open one on a grey tint. */
const sideTabClass = (on: boolean) => cn(
  'block w-full rounded-[7px] px-2.5 py-[7px] text-left text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-brand/30',
  on ? 'bg-surface-sunken font-semibold text-ink' : 'text-ink-3 hover:bg-surface-muted hover:text-ink',
);
