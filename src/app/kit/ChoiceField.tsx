import type { ReactNode } from 'react';
import { ChoicePills, type ChoicePill } from './ChoicePills';

/**
 * A labelled row of choice pills, as a form field (the facts boards' "seg" fields, FAT-187): the label above, the
 * pills, then the hint, or the error in its place. The pills are named by the label; `id` names the error.
 */
export function ChoiceField<T extends string>({ id, label, optional = false, options, value, onChange, hint, error }: {
  id: string; label: string; optional?: boolean; options: ChoicePill<T>[]; value: T | null; onChange: (v: T) => void; hint?: ReactNode; error?: string;
}) {
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium text-ink">{label}{optional && <span className="font-normal text-ink-muted"> (optional)</span>}</p>
      <ChoicePills label={label} options={options} value={value} onChange={onChange} invalid={Boolean(error)} describedBy={error ? `${id}-error` : undefined} />
      {hint && !error && <p className="text-xs text-ink-muted">{hint}</p>}
      {error && <p id={`${id}-error`} className="text-sm text-danger">{error}</p>}
    </div>
  );
}
