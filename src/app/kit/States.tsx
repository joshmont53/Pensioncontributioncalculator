import type { ReactNode } from 'react';
import { cn } from '../components/ui/utils';
import { Button } from './Button';
import { Card } from './Card';

export function LoadingState({ label = 'Loading…', className }: { label?: string; className?: string }) {
  return <p role="status" className={cn('text-sm text-ink-muted', className)}>{label}</p>;
}

/** Something failed to load or save. Says what happened and, where it can, offers a retry. */
export function ErrorState({ title, message, onRetry, className }: { title?: ReactNode; message: ReactNode; onRetry?: () => void; className?: string }) {
  return (
    <Card role="alert" className={cn('border-danger-line bg-danger-soft p-5 text-sm', className)}>
      {title && <p className="mb-1 font-medium text-ink">{title}</p>}
      <p className="text-danger">{message}</p>
      {onRetry && <Button variant="secondary" size="sm" className="mt-3" onClick={onRetry}>Try again</Button>}
    </Card>
  );
}

/** Nothing here yet, or nothing found: what it means and what to do next. */
export function EmptyState({ title, children, action, className }: { title: ReactNode; children?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <Card className={cn('p-10 text-center', className)}>
      <p className="mb-1 font-medium text-ink">{title}</p>
      {children && <div className="text-sm text-ink-muted">{children}</div>}
      {action && <div className="mt-4 flex justify-center gap-2">{action}</div>}
    </Card>
  );
}

/** A short inline message under a form or section. */
export function InlineError({ children, className }: { children: ReactNode; className?: string }) {
  return <p role="alert" className={cn('text-sm text-danger', className)}>{children}</p>;
}

/** Amber note: something left out, assumed or worth checking. */
export function Notice({ title, children, className, role }: { title?: ReactNode; children: ReactNode; className?: string; role?: 'status' | 'alert' }) {
  return (
    <div role={role} className={cn('rounded-xl border border-warn-line bg-warn-soft px-4 py-3 text-sm text-warn', className)}>
      {title && <p className="mb-1 font-medium">{title}</p>}
      {children}
    </div>
  );
}
