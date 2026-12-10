import { TAX_KEYS, TAX_TABLE, type TaxKeyDef, type TaxUnit, type TaxValue } from './data.js';
import { DEFAULT_PROJECTION_ASSUMPTIONS, resolveTaxYears, type ProjectionAssumptions } from './resolve.js';
import { SOURCES, type SourceId } from './sources.js';
import { taxYearLabel } from '../taxYear.js';
import type { EconomicKey } from '../config/economic.js';
import { describeEconomicDefault } from '../config/report.js';

const gbp = (n: number, pence: boolean) =>
  `£${n.toLocaleString('en-GB', { minimumFractionDigits: pence ? 2 : 0, maximumFractionDigits: pence ? 2 : 0 })}`;

/** A value in its unit; `months` is for the rental void months assumption and the private residence relief final period. */
export function formatTaxValue(value: TaxValue, unit: TaxUnit): string {
  if (value === null) return '–';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  switch (unit) {
    case 'gbp': return gbp(value, !Number.isInteger(value));
    case 'gbpWeekly': return `${gbp(value, true)}/wk`;
    case 'rate': return `${Number((value * 100).toFixed(4))}%`;
    case 'age': return String(value);
    case 'years': return `${value} ${value === 1 ? 'year' : 'years'}`;
    case 'flag': return value ? 'Yes' : 'No';
    case 'months': return `${value} ${value === 1 ? 'month' : 'months'}`;
  }
}

const describe = (a: number | ((y: number) => number), key: EconomicKey, isDefault: boolean) =>
  typeof a === 'number' ? `${Number((a * 100).toFixed(4))}%` : isDefault ? describeEconomicDefault(key) : 'varies by year';

/**
 * Markdown review of the tax tables: every key for each year from 2026/27 to
 * `toYear`, marked by status, with sources. Kept in docs/cashflow/tax-tables.md
 * by a file-snapshot test, so the document always matches the data.
 */
export function renderTaxTableReport(toYear: number, assumptions: ProjectionAssumptions = DEFAULT_PROJECTION_ASSUMPTIONS): string {
  const years = resolveTaxYears(toYear, assumptions);
  const isDefault = assumptions === DEFAULT_PROJECTION_ASSUMPTIONS;
  const sourceNumbers = new Map<SourceId, number>();
  const cite = (id: SourceId) => {
    if (!sourceNumbers.has(id)) sourceNumbers.set(id, sourceNumbers.size + 1);
    return `[${sourceNumbers.get(id)}]`;
  };

  const out: string[] = [
    '# Cash flow modeller: UK tax tables (rUK)',
    '',
    '<!-- Generated from packages/core/src/cashflow/taxTables/data.ts. Do not edit by hand:',
    '     run `pnpm docs:tax-tables` after changing the data. -->',
    '',
    'Values by tax year. **Bold** = legislated; *italic †* = announced (policy published, not yet in law,',
    'or a proposed rate); plain ‡ = projected by the rule shown. Rates as percentages; money in £ a year unless marked /wk.',
    '',
    `Projected years use the default economic assumptions (docs/cashflow/config-keys.md; overridable from Phase 1b): CPI ${describe(assumptions.cpi, 'economic.cpi', isDefault)},`,
    `RPI ${describe(assumptions.rpi, 'economic.rpi', isDefault)}, earnings ${describe(assumptions.earnings, 'economic.earnings', isDefault)}; triple lock = highest of CPI, earnings and the triple lock minimum (${describe(assumptions.tripleLockMinimum ?? DEFAULT_PROJECTION_ASSUMPTIONS.tripleLockMinimum!, 'economic.tripleLockMinimum', true)}).`,
    '',
  ];

  const header = `| Item | ${years.map((y) => taxYearLabel(y.year)).join(' | ')} | Source / rule | Notes |`;
  const divider = `|---|${years.map(() => '--:').join('|')}|---|---|`;

  let group = '';
  for (const key of TAX_KEYS) {
    const d = TAX_TABLE[key] as TaxKeyDef;
    if (d.group !== group) {
      group = d.group;
      out.push(`## ${group}`, '', header, divider);
    }
    const cells = years.map((y) => {
      const text = formatTaxValue(y.values[key], d.unit);
      const p = y.provenance[key];
      if (p.status === 'legislated') return `**${text}**`;
      if (p.status === 'announced') return `*${text} †*`;
      return `${text} ‡`;
    });
    const sources = [...new Set(d.segments.map((s) => s.source))].map(cite).join(' ');
    const projected = years.find((y) => y.provenance[key].status === 'projected')?.provenance[key];
    const rule = projected && projected.status === 'projected' ? `; after ${taxYearLabel(d.knownTo)}: ${projected.rule}` : '';
    const notes = [...new Set(d.segments.map((s) => s.note).filter(Boolean))].join('. ');
    out.push(`| ${d.label} | ${cells.join(' | ')} | ${sources}${rule} | ${notes} |`);
    const next = TAX_KEYS[TAX_KEYS.indexOf(key) + 1];
    if (!next || (TAX_TABLE[next] as TaxKeyDef).group !== group) out.push('');
  }

  out.push('## Sources', '');
  for (const [id, n] of sourceNumbers) {
    const s = SOURCES[id];
    out.push(`${n}. [${s.title}](${s.url}): ${s.checked ? `checked ${s.checked}` : '**not yet re-verified**'}`);
  }
  out.push('');
  return out.join('\n');
}
