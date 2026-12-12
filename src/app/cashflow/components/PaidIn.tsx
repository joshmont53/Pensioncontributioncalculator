import { useState } from 'react';
import { SubCard } from '../../kit';

type ScenarioRef = { id: string; name: string };

/**
 * What's paid into an account, on its record (FAT-187; "Paying in, in each scenario" as the FactAssets board from
 * FAT-188): read-only, each with Edit, which opens the Contributions page, where all money going in is set up. "Add on
 * Contributions" opens it in add mode with this account chosen. Subscriptions are per scenario; Lifetime ISA payments
 * are the same in every scenario, so they show under every pill.
 */
export function PaidIn({ scenarios, scenarioId, itemsIn, onOpen, onAdd, addNote }: {
  scenarios: ScenarioRef[];
  scenarioId: string;
  /** What's paid in, in a scenario. */
  itemsIn: (scenarioId: string) => { key: string; text: string; id: string }[];
  onOpen?: (id: string) => void;
  /** Opens Contributions to add a payment into this account; without it (not saved yet) the note says so. */
  onAdd?: () => void;
  /** In place of the board's note, e.g. before the account is saved. */
  addNote?: string;
}) {
  const [sel, setSel] = useState(scenarios.some((s) => s.id === scenarioId) ? scenarioId : scenarios[0]?.id ?? '');
  const scenario = scenarios.find((s) => s.id === sel);
  if (!scenario) return null;
  const items = itemsIn(scenario.id);
  return (
    <SubCard
      title="Paying in, in each scenario"
      note={addNote ?? 'Set up on Contributions, where the ISA allowance and reliefs are checked; it opens with this account filled in. Listed here so the record shows everything.'}
      addLabel="Add on Contributions"
      onAdd={onAdd}
      addDisabled={!onAdd}
      scenarios={scenarios}
      scenarioId={sel}
      onScenario={setSel}
      items={items.map((x) => ({ key: x.key, text: x.text, editLabel: `Edit ${x.text} on Contributions`, onEdit: () => onOpen?.(x.id) }))}
      empty={`None in ${scenario.name}.`}
    />
  );
}
