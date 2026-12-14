import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { cn } from '../components/ui/utils';

const track = 'inline-flex rounded-lg bg-surface-sunken p-0.5';
const segment = (on: boolean) => cn(
  'rounded-md px-3 py-1.5 text-[13px] whitespace-nowrap outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-brand/30',
  on ? 'bg-surface font-medium text-ink shadow-sm' : 'text-ink-3 hover:text-ink',
);
/** The CashFlow board's switches: bordered, no track, the chosen one black. */
const darkTrack = 'inline-flex gap-0.5 rounded-lg border border-line bg-surface p-[3px]';
const darkSegment = (on: boolean) => cn(
  'rounded-md px-3 py-1.5 text-[13px] font-medium whitespace-nowrap outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-brand/30',
  on ? 'bg-ink text-white' : 'text-ink-3 hover:text-ink',
);

export interface SegmentOption<T extends string> { value: T; label: ReactNode }

/**
 * Two to four mutually exclusive choices, e.g. "Nominal / Today's
 * money". Buttons with aria-pressed inside a labelled group.
 */
export function SegmentedControl<T extends string>({
  label, options, value, onChange, className, tone = 'light',
}: { label: string; options: SegmentOption<T>[]; value: T; onChange: (v: T) => void; className?: string; tone?: 'light' | 'dark' }) {
  const look = tone === 'dark' ? darkSegment : segment;
  return (
    <div role="group" aria-label={label} className={cn(tone === 'dark' ? darkTrack : track, className)}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button key={o.value} type="button" aria-pressed={on} onClick={() => onChange(o.value)} className={look(on)}>
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export interface SegmentLink { key: string; to: string; label: ReactNode; current: boolean }

/** The same look for a choice between pages: a nav of links, the current one marked. */
export function SegmentedLinks({ label, items, className }: { label: string; items: SegmentLink[]; className?: string }) {
  return (
    <nav aria-label={label} className={cn(track, className)}>
      {items.map((i) => (
        <Link key={i.key} to={i.to} aria-current={i.current ? 'page' : undefined} className={segment(i.current)}>{i.label}</Link>
      ))}
    </nav>
  );
}
