import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '../components/ui/utils';

/** The card look, for elements that can't be a <Card> (a <section>, <details>…). */
export const cardClass = 'rounded-2xl border border-line bg-surface';

/** White card with a hairline border: the main container on every screen. */
export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn(cardClass, className)} {...props} />;
}

/** Card heading: title, optional description and actions on the right. */
export function CardHeader({
  title, titleId, description, actions, as: H = 'h2', className,
}: { title: ReactNode; titleId?: string; description?: ReactNode; actions?: ReactNode; as?: 'h1' | 'h2' | 'h3'; className?: string }) {
  return (
    <div className={cn('flex flex-wrap items-start justify-between gap-3', className)}>
      <div className="min-w-0">
        <H id={titleId} className={cn('font-semibold text-ink', H === 'h1' ? 'text-xl tracking-[-0.01em]' : 'text-base')}>{title}</H>
        {description && <p className="mt-0.5 text-sm text-ink-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
