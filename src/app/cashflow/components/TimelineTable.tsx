import type { Person, Timeline } from '@calc/core/cashflow';
import { cardClass, Td, Th, Tr } from '../../kit';

interface Props {
  timeline: Timeline;
  /** People to show ages for (living, with a date of birth). */
  people: Person[];
}

/** The year axis: one row per tax year, with each person's age on 6 April. */
export function TimelineTable({ timeline, people }: Props) {
  const names = new Map(people.map((p) => [p.id, p.firstName]));
  return (
    <section aria-labelledby="timeline-title" className={`${cardClass} mb-6 overflow-hidden`}>
      <div className="px-6 pt-5 pb-3">
        <h2 id="timeline-title" className="text-base font-semibold text-ink">
          Timeline
        </h2>
        <p className="text-sm text-ink-muted">
          Ages on 6 April each tax year, and each client’s final modelled year.
        </p>
      </div>
      <div className="max-h-[32rem] overflow-auto">
        <table aria-labelledby="timeline-title" className="w-full border-collapse text-sm">
          <thead className="sticky top-0">
            <tr>
              <Th scope="col" className="border-t px-6">Tax year</Th>
              {people.map((p) => (
                <Th key={p.id} scope="col" num className="border-t">{p.firstName}</Th>
              ))}
              <Th scope="col" className="border-t px-6">Notes</Th>
            </tr>
          </thead>
          <tbody>
            {timeline.years.map((y) => (
              <Tr key={y.taxYear} className={y.finalYearOf.length ? 'bg-warn-soft' : undefined}>
                <Td className="px-6 py-1.5 tabular-nums text-ink">{y.label}</Td>
                {people.map((p) => (
                  <Td key={p.id} num className="py-1.5">{y.ages[p.id] ?? '–'}</Td>
                ))}
                <Td className="px-6 py-1.5 text-warn">{y.finalYearOf.map((id) => `${names.get(id)}’s final year`).join(' · ')}</Td>
              </Tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
