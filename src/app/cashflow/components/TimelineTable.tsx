import type { Person, Timeline } from '@calc/core/cashflow';
import { card } from '../styles';

interface Props {
  timeline: Timeline;
  /** People to show ages for (living, with a date of birth). */
  people: Person[];
}

/** The year axis: one row per tax year, with each person's age on 6 April. Figures arrive from Phase 2. */
export function TimelineTable({ timeline, people }: Props) {
  const names = new Map(people.map((p) => [p.id, p.firstName]));
  return (
    <section aria-labelledby="timeline-title" className={`${card} mb-6 overflow-hidden`}>
      <div className="px-6 pt-5 pb-3">
        <h2 id="timeline-title" className="text-base font-semibold text-[#1a1a18]">
          Timeline
        </h2>
        <p className="text-sm text-[#8a8a84]">
          Ages on 6 April each tax year. Income, tax, spending and assets will appear here as the calculations are added (from Phase 2).
        </p>
      </div>
      <div className="max-h-[32rem] overflow-auto">
        <table aria-labelledby="timeline-title" className="w-full text-sm">
          <thead className="sticky top-0 bg-[#f7f7f5] text-left text-[#8a8a84]">
            <tr>
              <th scope="col" className="px-6 py-2 font-medium">
                Tax year
              </th>
              {people.map((p) => (
                <th key={p.id} scope="col" className="px-4 py-2 font-medium text-right">
                  {p.firstName}
                </th>
              ))}
              <th scope="col" className="px-6 py-2 font-medium">
                Notes
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-black/5">
            {timeline.years.map((y) => (
              <tr key={y.taxYear} className={y.finalYearOf.length ? 'bg-amber-50' : undefined}>
                <td className="px-6 py-1.5 tabular-nums text-[#1a1a18]">{y.label}</td>
                {people.map((p) => (
                  <td key={p.id} className="px-4 py-1.5 text-right tabular-nums">
                    {y.ages[p.id] ?? '–'}
                  </td>
                ))}
                <td className="px-6 py-1.5 text-amber-900">{y.finalYearOf.map((id) => `${names.get(id)}’s final year`).join(' · ')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
