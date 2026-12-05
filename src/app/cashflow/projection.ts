// Running the engine for the scenario screen, and shaping its output for the
// chart (FAT-59). No components here, so Vite can hot-reload the screens.

import {
  project, taxYearLabel,
  type AssumptionOverride, type Case, type CasePersonProfile, type IncomeWithDetails, type Person, type Projection, type Scenario,
} from '@calc/core/cashflow';

export interface ProjectionInputs {
  caseRecord: Case;
  scenario: Scenario;
  people: Person[];
  profiles: CasePersonProfile[];
  incomes: IncomeWithDetails[];
  overrides: AssumptionOverride[];
}

/** The scenario's projection. */
export function scenarioProjection(d: ProjectionInputs): Projection {
  return project(
    { caseRecord: d.caseRecord, people: d.people, profiles: d.profiles, incomes: d.incomes },
    { id: d.scenario.id, caseId: d.scenario.caseId },
    { overrides: d.overrides },
  );
}

/** Nominal: the money of each year. Real: today's money (the first projected year's prices). */
export type Basis = 'nominal' | 'real';

export interface ChartRow {
  year: number;
  label: string;
  /** Living clients' ages on 6 April, e.g. "Ann 61, Bob 63". */
  ages: string;
  /** Just the ages, for the axis: "61 / 63". */
  agesShort: string;
  gross: number;
  tax: number;
  net: number;
}

/** One row per projected year, straight from the engine (divided by the year's CPI index for today's money). */
export function chartRows(p: Projection, people: Pick<Person, 'id' | 'firstName' | 'isClient'>[], basis: Basis): ChartRow[] {
  const clients = people.filter((x) => x.isClient);
  return p.years.map((y) => {
    const k = basis === 'real' ? y.cpiIndex : 1;
    const sum = (f: (py: Projection['years'][number]['people'][number]) => number) => y.people.reduce((t, py) => t + f(py), 0) / k;
    const ages = clients
      .map((c) => ({ c, age: y.people.find((py) => py.personId === c.id && py.alive)?.age ?? null }))
      .filter((a) => a.age != null);
    return {
      year: y.year,
      label: taxYearLabel(y.year),
      ages: ages.map((a) => `${a.c.firstName} ${a.age}`).join(', '),
      agesShort: ages.map((a) => a.age).join(' / '),
      gross: sum((py) => py.grossIncome),
      tax: sum((py) => py.tax),
      net: sum((py) => py.netIncome),
    };
  });
}
