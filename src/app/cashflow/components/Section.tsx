import type { ReactNode } from 'react';
import { cardClass, CardHeader, InlineError } from '../../kit';

/** A titled card on the client page, with optional header actions and an empty message. */
export function Section({
  title, empty, isEmpty, actions, error, children,
}: { title: string; empty: ReactNode; isEmpty: boolean; actions?: ReactNode; error?: string | null; children?: ReactNode }) {
  const id = `section-${title.toLowerCase().replace(/\s+/g, '-')}`;
  return (
    <section aria-labelledby={id} className={`${cardClass} mb-6 overflow-hidden`}>
      <CardHeader title={title} titleId={id} actions={actions} className="items-center px-6 pt-5 pb-3" />
      {error && <InlineError className="px-6 pb-3">{error}</InlineError>}
      {isEmpty ? <div className="px-6 pb-5 text-sm text-ink-muted">{empty}</div> : <div className="pb-2">{children}</div>}
    </section>
  );
}
