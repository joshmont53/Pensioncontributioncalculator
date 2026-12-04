import { taxYearLabel } from '../taxYear.js';
import { TAX_TABLE } from '../taxTables/data.js';
import { ECONOMIC_ASSUMPTIONS, type EconomicKey } from './economic.js';
import { CONFIG_KEYS, CONFIG_REGISTRY, formatConfigBound, type ConfigKeyDef } from './registry.js';

const UNIT_NAMES = { rate: 'rate', gbp: '£ a year', gbpWeekly: '£ a week', age: 'age', flag: 'yes/no (1/0)' } as const;
const esc = (s: string) => s.replace(/\|/g, '\\|');

function range(d: ConfigKeyDef) {
  if (d.unit === 'flag') return '0 or 1';
  return `${formatConfigBound(d.unit, d.min)} to ${formatConfigBound(d.unit, d.max)}${d.integer ? ', whole' : ''}`;
}

/** e.g. "3% from 2026/27; same as CPI inflation from 2030/31". */
export function describeEconomicDefault(key: EconomicKey) {
  return ECONOMIC_ASSUMPTIONS[key].defaults
    .map((x) => {
      const v = 'value' in x ? formatConfigBound('rate', x.value) : `same as ${CONFIG_REGISTRY[x.sameAs].label}`;
      return `${v} from ${taxYearLabel(x.from)}`;
    })
    .join('; ');
}

/**
 * Markdown list of every overridable setting. Kept in docs/cashflow/config-keys.md
 * by a file-snapshot test (pnpm docs:config-keys), so it always matches the code.
 */
export function renderConfigKeyReport(): string {
  const out: string[] = [
    '# Cash Flow Modeller: settings that can be overridden',
    '',
    '<!-- GENERATED from packages/core/src/cashflow/config by `pnpm docs:config-keys`. Do not edit by hand. -->',
    '',
    'Every value below can be overridden as an adviser default, for a case, or for a scenario, for any range of tax years (`assumption_overrides`). Overrides outside the range are refused. Rates are stored as fractions (2% = 0.02).',
    '',
    `${CONFIG_KEYS.length} settings.`,
    '',
    '## Economic assumptions',
    '',
    '| Key | Setting | Default | Basis | Allowed |',
    '|---|---|---|---|---|',
  ];
  for (const k of CONFIG_KEYS) {
    const d = CONFIG_REGISTRY[k];
    if (d.kind !== 'economic') continue;
    const e = ECONOMIC_ASSUMPTIONS[k as EconomicKey];
    out.push(`| \`${k}\` | ${esc(d.label)} | ${describeEconomicDefault(k as EconomicKey)} | ${esc(e.basis)} | ${range(d)} |`);
  }
  out.push('', '## Tax figures', '', 'Defaults are the shipped tax tables (see [tax-tables.md](tax-tables.md) for values and sources).', '');
  let group = '';
  for (const k of CONFIG_KEYS) {
    const d = CONFIG_REGISTRY[k];
    if (d.kind !== 'tax') continue;
    if (d.group !== group) {
      group = d.group;
      out.push('', `### ${group}`, '', '| Key | Setting | Unit | Allowed |', '|---|---|---|---|');
    }
    out.push(`| \`${k}\` | ${esc(TAX_TABLE[k as keyof typeof TAX_TABLE].label)} | ${UNIT_NAMES[d.unit]} | ${range(d)} |`);
  }
  return out.join('\n') + '\n';
}
