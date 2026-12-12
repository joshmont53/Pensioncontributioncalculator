import { cn } from '../components/ui/utils';

export interface ChoicePill<T extends string> { value: T; label: string; disabled?: boolean; title?: string }

/**
 * A short choice shown as buttons in a row, the chosen one filled (the facts boards' "seg" fields, FAT-186): sex,
 * tax residency, protection. Nothing is pressed while nothing is chosen.
 */
export function ChoicePills<T extends string>({ label, options, value, onChange, invalid = false, describedBy }: {
  label: string; options: ChoicePill<T>[]; value: T | null; onChange: (v: T) => void; invalid?: boolean; describedBy?: string;
}) {
  return (
    <div role="group" aria-label={label} aria-invalid={invalid || undefined} aria-describedby={describedBy} className="flex flex-wrap gap-1.5">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={on}
            disabled={o.disabled}
            title={o.title}
            onClick={() => onChange(o.value)}
            className={cn(
              'rounded-[7px] border px-2.5 py-1.5 text-[13px] outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-brand/30 disabled:cursor-not-allowed disabled:opacity-50',
              on ? 'border-ink bg-ink text-white' : 'border-line-strong bg-surface text-ink-2 hover:border-ink-muted',
              invalid && !on && 'border-danger',
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
