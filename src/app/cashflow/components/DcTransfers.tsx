import type { DcPension, Person, ScenarioEvent, ScenarioEventSave } from '@calc/core/cashflow';
import { PlanTransfers } from './PlanTransfers';

interface Props {
  scenario: { id: string; name: string; caseId: string };
  pot: DcPension;
  /** The holder's other pots this scenario sees, existing and new in it: where the money can go. */
  targets: DcPension[];
  /** The case's first tax year, the default year of a transfer. */
  caseStartTaxYear: number;
  /** The holder, for their age beside each tax year. */
  holder: Pick<Person, 'firstName' | 'dateOfBirth'>;
  /** This scenario's transfers out of the pot. */
  transfers: ScenarioEvent[];
  onSave: (id: string | null, values: ScenarioEventSave) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

/**
 * A pot's transfers out in the open scenario (FAT-173), under its row in the Pensions section: into any of the
 * holder's other pots, existing or new in the scenario. The base scenario has them too.
 */
export function DcTransfers({ scenario, pot, targets, caseStartTaxYear, holder, transfers, onSave, onDelete }: Props) {
  return (
    <PlanTransfers
      scenario={scenario}
      source={{ id: pot.id, name: pot.provider, personId: pot.personId }}
      targets={targets.map((t) => ({ id: t.id, label: t.scenarioId ? `${t.provider} (new in ${scenario.name})` : t.provider, newInScenario: t.scenarioId != null }))}
      pension={{ protectedPot: pot.tfcRate != null || pot.protectedPensionAge != null }}
      caseStartTaxYear={caseStartTaxYear}
      holders={[holder]}
      transfers={transfers}
      summaryPlans={[pot, ...targets]}
      noTargets="None. To transfer it, add another pension for them first (it can be new in this scenario)."
      onSave={onSave}
      onDelete={onDelete}
    />
  );
}
