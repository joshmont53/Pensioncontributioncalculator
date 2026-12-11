import type { DcPension, Person, ScenarioEvent, ScenarioEventSave } from '@calc/core/cashflow';
import { transfersFor } from '../transfers';
import { PlanTransfers } from './PlanTransfers';

interface Props {
  /** The scenarios the pot is in (a pot new in a scenario is only in that one). */
  scenarios: { id: string; name: string; caseId: string }[];
  /** The scenario shown first: the open one. */
  scenarioId: string;
  pot: DcPension;
  /** The holder's other pots, existing and new in any scenario: where the money can go. */
  others: DcPension[];
  /** The case's first tax year, the default year of a transfer. */
  caseStartTaxYear: number;
  /** The holder, for their age beside each tax year. */
  holder: Pick<Person, 'firstName' | 'dateOfBirth'>;
  /** The case's scenario events: each scenario's transfers out of the pot are picked out. */
  events: ScenarioEvent[];
  onSave: (id: string | null, values: ScenarioEventSave) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

/**
 * A pot's transfers out in each scenario (FAT-173; a sub-card from FAT-187): into any of the holder's other pots that
 * scenario sees, existing or new in it. The base scenario has them too.
 */
export function DcTransfers({ scenarios, scenarioId, pot, others, caseStartTaxYear, holder, events, onSave, onDelete }: Props) {
  return (
    <PlanTransfers
      scenarios={scenarios}
      scenarioId={scenarioId}
      title="Transfers in each scenario"
      source={{ id: pot.id, name: pot.provider, personId: pot.personId }}
      targetsIn={(s) => others.filter((t) => t.scenarioId == null || t.scenarioId === s.id)
        .map((t) => ({ id: t.id, label: t.scenarioId ? `${t.provider} (new in ${s.name})` : t.provider, newInScenario: t.scenarioId != null }))}
      pension={{ protectedPot: pot.tfcRate != null || pot.protectedPensionAge != null }}
      caseStartTaxYear={caseStartTaxYear}
      holders={[holder]}
      transfersIn={(id) => transfersFor(events, id, pot.id)}
      summaryPlans={[pot, ...others]}
      noTargets="None. To transfer it, add another pension for them first (it can be new in this scenario)."
      onSave={onSave}
      onDelete={onDelete}
    />
  );
}
