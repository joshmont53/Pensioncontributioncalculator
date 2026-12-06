import { useId, useState, type ReactNode } from 'react';
import { cn } from '../components/ui/utils';
import { formatPounds } from '../format';

// The one-page calculator layout (FAT-157), as in the FAT-149 mockups: inputs in
// a column on the left, results on the right, updating as you type.

/** Inputs on the left, results on the right; the inputs drop above the results on narrow screens. */
export function CalcPage({ title, subtitle, inputs, children }: { title: string; subtitle: ReactNode; inputs: ReactNode; children: ReactNode }) {
  return (
    <div className="flex min-h-full flex-wrap items-stretch bg-surface text-ink">
      <aside aria-label="Inputs" className="box-border max-w-[400px] flex-[1_1_340px] border-r border-line bg-[#fcfcfd] px-6 pt-6 pb-10">
        <h1 className="text-[22px] font-semibold">{title}</h1>
        <p className="mt-1 text-[13px] text-ink-muted">{subtitle}</p>
        {inputs}
      </aside>
      <main className="min-w-0 flex-[999_1_560px] px-8 pt-6 pb-12">{children}</main>
    </div>
  );
}

/** "INCOME A YEAR" above a group of inputs. */
export function InputHeading({ children }: { children: ReactNode }) {
  return <p className="mt-[18px] mb-1 text-[11px] font-semibold tracking-[.06em] text-ink-muted uppercase">{children}</p>;
}

const inputClass = 'h-9 w-[120px] shrink-0 rounded-lg border border-[#d1d5db] bg-surface px-2.5 text-right text-sm tabular-nums outline-none '
  + 'focus-visible:border-brand focus-visible:ring-[3px] focus-visible:ring-brand/20';

function Row({ label, hint, title, children }: { label: string; hint?: ReactNode; title?: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="flex items-center justify-between gap-3 py-1.5 text-sm text-ink-2">
      <label htmlFor={id} title={title} className="text-sm font-normal text-ink-2">
        {label}
        {hint && <span className="block text-xs font-normal text-ink-muted">{hint}</span>}
      </label>
      {children(id)}
    </div>
  );
}

/** A pounds input: shows "£60,000"; while typing, digits only. Arrow keys step by `step`. */
export function MoneyField({ label, hint, title, value, onChange, step = 100 }: {
  label: string; hint?: ReactNode; title?: string; value: number; onChange: (v: number) => void; step?: number;
}) {
  const [focused, setFocused] = useState(false);
  return (
    <Row label={label} hint={hint} title={title}>
      {(id) => (
        <input
          id={id} type="text" inputMode="numeric" className={inputClass}
          value={focused ? (value === 0 ? '' : String(value)) : formatPounds(value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onChange={(e) => {
            const digits = e.target.value.replace(/\D/g, '');
            onChange(digits === '' ? 0 : parseInt(digits, 10));
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowUp') { e.preventDefault(); onChange(value + step); }
            else if (e.key === 'ArrowDown') { e.preventDefault(); onChange(Math.max(0, value - step)); }
          }}
        />
      )}
    </Row>
  );
}

const round4 = (n: number) => Math.round(n * 10000) / 10000;

/** A percentage input; `value` is a decimal (0.03 for 3%). Saved when you leave the box. */
export function PercentField({ label, hint, title, value, onChange, step = 0.1 }: {
  label: string; hint?: ReactNode; title?: string; value: number; onChange: (v: number) => void; step?: number;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const formatted = String(Math.round(value * 10000) / 100);
  return (
    <Row label={label} hint={hint} title={title}>
      {(id) => (
        <input
          id={id} type="text" inputMode="decimal" className={inputClass}
          value={draft ?? `${formatted}%`}
          onFocus={() => setDraft(value === 0 ? '' : formatted)}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={(e) => {
            const n = parseFloat(e.target.value);
            onChange(Number.isFinite(n) ? n / 100 : 0);
            setDraft(null);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowUp') { e.preventDefault(); onChange(round4(value + step / 100)); }
            else if (e.key === 'ArrowDown') { e.preventDefault(); onChange(Math.max(0, round4(value - step / 100))); }
          }}
        />
      )}
    </Row>
  );
}

/** A year input, saved when you leave the box. */
export function YearField({ label, hint, title, value, onChange }: {
  label: string; hint?: ReactNode; title?: string; value: number; onChange: (v: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <Row label={label} hint={hint} title={title}>
      {(id) => (
        <input
          id={id} type="text" inputMode="numeric" className={inputClass}
          value={draft ?? String(value)}
          onFocus={() => setDraft(String(value))}
          onChange={(e) => setDraft(e.target.value.replace(/\D/g, ''))}
          onBlur={(e) => {
            const n = parseInt(e.target.value, 10);
            if (Number.isFinite(n)) onChange(n);
            setDraft(null);
          }}
        />
      )}
    </Row>
  );
}

/** A tick box on the right of its label. */
export function CheckField({ label, hint, checked, onChange }: { label: string; hint?: ReactNode; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <Row label={label} hint={hint}>
      {(id) => <input id={id} type="checkbox" className="size-4 accent-brand" checked={checked} onChange={(e) => onChange(e.target.checked)} />}
    </Row>
  );
}

/** Two or more mutually exclusive choices as a segmented row, e.g. Plan 2 / Plan 5. */
export function Choice<T extends string | number>({ label, options, value, onChange, className }: {
  label: string; options: { value: T; label: string }[]; value: T; onChange: (v: T) => void; className?: string;
}) {
  return (
    <div role="group" aria-label={label} className={cn('my-1.5 flex gap-0.5 rounded-lg border border-line p-[3px]', className)}>
      {options.map((o) => (
        <button
          key={String(o.value)} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}
          className={cn('flex-1 rounded-md px-3 py-[7px] text-[13px] font-medium', o.value === value ? 'bg-ink text-white' : 'text-ink-3 hover:text-ink')}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** A full-width button that opens or closes a block of extra inputs or results. */
export function Disclosure({ label, description, open, onToggle, large }: {
  label: string; description?: string; open: boolean; onToggle: () => void; large?: boolean;
}) {
  return (
    <button
      type="button" aria-expanded={open} onClick={onToggle}
      className={cn(
        'flex w-full items-center justify-between gap-3 border border-line bg-surface text-left hover:border-ink-muted',
        large ? 'rounded-[14px] px-5 py-[18px]' : 'mt-2.5 rounded-lg px-3 py-2.5 text-sm',
      )}
    >
      <span>
        <span className={cn('block', large && 'text-base font-semibold')}>{label}</span>
        {description && <span className="mt-[3px] block text-[13px] text-ink-muted">{description}</span>}
      </span>
      <span aria-hidden="true">{open ? '−' : '+'}</span>
    </button>
  );
}

/** A results section: a white card with a heading. */
export function Panel({ title, note, actions, children, className }: {
  title: string; note?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string;
}) {
  return (
    <section aria-label={title} className={cn('rounded-[14px] border border-line px-5 py-[18px]', className)}>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold">{title}</h2>
        {actions}
      </div>
      {note && <p className="mb-3 -mt-1 text-[13px] leading-relaxed text-ink-muted">{note}</p>}
      {children}
    </section>
  );
}

/** A label and figure on one line; `total` adds a rule above and bold. */
export function Line({ label, value, total, muted, valueClass }: {
  label: ReactNode; value: ReactNode; total?: 'single' | 'double'; muted?: boolean; valueClass?: string;
}) {
  return (
    <div className={cn(
      'flex items-baseline justify-between gap-3 py-1.5 text-sm tabular-nums',
      total === 'single' && 'border-t border-line font-semibold',
      total === 'double' && 'border-t-2 border-line font-semibold',
      muted && 'opacity-50',
    )}>
      <span>{label}</span>
      <span className={cn('shrink-0 text-right', valueClass)}>{value}</span>
    </div>
  );
}

/** A small uppercase heading inside a panel. */
export function SubHeading({ children }: { children: ReactNode }) {
  return <p className="mt-3 mb-1 text-[11px] font-semibold tracking-[.06em] text-ink-muted uppercase">{children}</p>;
}

/** A headline figure on a tinted tile. */
export function Tile({ label, value, detail, tone }: { label: string; value: ReactNode; detail?: ReactNode; tone: 'brand' | 'info' | 'grey' }) {
  const bg = tone === 'brand' ? 'bg-[#eef5f0]' : tone === 'info' ? 'bg-[#e8eef8]' : 'bg-surface-muted';
  const ink = tone === 'brand' ? 'text-[#2f6b4f]' : tone === 'info' ? 'text-info' : 'text-ink-3';
  return (
    <div className={cn('rounded-[14px] px-[18px] py-4', bg)}>
      <p className={cn('text-xs font-semibold tracking-[.06em] uppercase', ink)}>{label}</p>
      <p className="mt-1.5 mb-0.5 text-[26px] font-semibold tabular-nums">{value}</p>
      {detail && <p className="text-[13px] text-ink-3">{detail}</p>}
    </div>
  );
}

/** A note in the amber or green callout style used for warnings and confirmations. */
export function Callout({ tone, children }: { tone: 'warn' | 'good' | 'danger'; children: ReactNode }) {
  const cls = tone === 'warn' ? 'border-warn-line bg-warn-soft text-warn' : tone === 'good' ? 'border-brand-line bg-brand-soft text-brand' : 'border-danger-line bg-danger-soft text-danger';
  return <div className={cn('mt-3 rounded-lg border px-3 py-2 text-[13px] leading-relaxed', cls)}>{children}</div>;
}
