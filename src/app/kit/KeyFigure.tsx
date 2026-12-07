import type { ReactNode } from 'react';
import { cn } from '../components/ui/utils';

/** A headline number with its label, e.g. "Net income £63,686". The value arrives already formatted. */
export function KeyFigure({ label, value, detail, className }: { label: ReactNode; value: ReactNode; detail?: ReactNode; className?: string }) {
  return (
    <div className={cn('min-w-0', className)}>
      <p className="text-xs text-ink-muted">{label}</p>
      <p className="mt-0.5 text-xl font-semibold tabular-nums text-ink">{value}</p>
      {detail && <p className="mt-0.5 text-xs text-ink-muted">{detail}</p>}
    </div>
  );
}
