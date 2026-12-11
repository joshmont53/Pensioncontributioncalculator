/**
 * What's paid into a holding, on Assets (FAT-187): read-only, each with a link to the Contributions page, where all
 * money going in is edited. A VCT, EIS or SEIS holding's subscriptions are listed by scenario.
 */
export function PaidIn({ name, items, onOpen }: { name: string; items: { key: string; text: string; id: string }[]; onOpen?: (id: string) => void }) {
  return (
    <div role="group" aria-label={`Paid into ${name}`} className="border-t border-line px-4 py-3 text-sm">
      <span className="font-medium text-ink">Paid in</span>
      {items.length === 0 && <p className="mt-1 text-ink-muted">None. Add payments on Contributions.</p>}
      <ul className="mt-1 space-y-1">
        {items.map((x) => (
          <li key={x.key} className="flex flex-wrap items-center justify-between gap-2 py-1">
            <span className="text-ink">{x.text}</span>
            {onOpen && <button type="button" onClick={() => onOpen(x.id)} className="whitespace-nowrap text-brand hover:underline">Edit on Contributions</button>}
          </li>
        ))}
      </ul>
    </div>
  );
}
