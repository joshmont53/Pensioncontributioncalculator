import { useId, type ReactNode } from 'react';
import { Button } from './Button';
import { TabList, tabIds } from './Tabs';

/**
 * What happens to a record in each scenario (FAT-184), on the saved record:
 * a heading, an optional Add, a tab per scenario, and the chosen scenario's
 * items (or an inline form) in the tab panel.
 */
export function ScenarioTabs({
  title, scenarios, value, onChange, addLabel = 'Add', onAdd, note, children,
}: {
  title: string;
  scenarios: { id: string; name: string }[];
  value: string;
  onChange: (scenarioId: string) => void;
  addLabel?: string;
  onAdd?: () => void;
  note?: ReactNode;
  children: ReactNode;
}) {
  const prefix = useId();
  const ids = tabIds(prefix, value);
  return (
    <section className="mt-6 border-t border-line pt-4">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold text-ink">{title}</h3>
        {onAdd && <Button size="sm" variant="secondary" onClick={onAdd}>{addLabel}</Button>}
      </div>
      {note && <p className="mt-1 text-[13px] text-ink-muted">{note}</p>}
      <TabList label="Scenario" idPrefix={prefix} className="mt-2" value={value} onChange={onChange} tabs={scenarios.map((s) => ({ id: s.id, label: s.name }))} />
      <div role="tabpanel" id={ids.panel} aria-labelledby={ids.tab} className="pt-3">{children}</div>
    </section>
  );
}
