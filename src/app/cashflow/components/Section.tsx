import type { ReactNode } from 'react';
import { card } from '../styles';

/** A titled card on the client page, with optional header actions and an empty message. */
export function Section({
  title, empty, isEmpty, actions, error, children,
}: { title: string; empty: ReactNode; isEmpty: boolean; actions?: ReactNode; error?: string | null; children?: ReactNode }) {
  const id = `section-${title.toLowerCase().replace(/\s+/g, '-')}`;
  return (
    <section aria-labelledby={id} className={`${card} mb-6 overflow-hidden`}>
      <div className="flex flex-wrap items-center justify-between gap-3 px-6 pt-5 pb-3">
        <h2 id={id} className="text-base font-semibold text-[#1a1a18]">
          {title}
        </h2>
        {actions && <div className="flex flex-wrap items-center gap-4">{actions}</div>}
      </div>
      {error && (
        <p role="alert" className="px-6 pb-3 text-sm text-red-700">
          {error}
        </p>
      )}
      {isEmpty ? <div className="px-6 pb-5 text-sm text-[#8a8a84]">{empty}</div> : <div className="pb-2">{children}</div>}
    </section>
  );
}
