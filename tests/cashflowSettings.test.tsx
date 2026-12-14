// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { CONFIG_REGISTRY } from '@calc/core/cashflow';
import { RepositoryError } from '../src/app/cashflow/data/errors';
import { afterText, allowedText, parseInput, resolveForLevel, settingGroups, settingsTabs, tabOfKey, toInput } from '../src/app/cashflow/settings';
import { makeCase, makeClient, makeOverride, makePerson, makeScenario, type FakeData } from './cashflow/fakeRepository';
import { currentPath, currentSearch, openAccountMenu, renderCashFlow } from './cashflow/renderCashFlow';

// FAT-51: the settings panel (simple view) at adviser, case and scenario level; in tabs since FAT-155.

afterEach(cleanup);

const household = makeClient({ name: 'Smith household' });
const ann = makePerson(household.id, { firstName: 'Ann', isClient: true, sex: 'female', dateOfBirth: '1965-04-06' });
const model = makeCase(household.id, { name: 'Model 2026', valuationDate: '2026-12-01', startTaxYear: 2026 });
const base = makeScenario(model.id, { name: 'Base' });
const early = makeScenario(model.id, { name: 'Retire at 60', isBase: false, sortOrder: 1 });
const data = (over: Partial<FakeData> = {}): FakeData => ({
  clients: [{ ...household }], people: [{ ...ann }], cases: [{ ...model }], scenarios: [{ ...base }, { ...early }], ...over,
});
const caseRow = (over: Parameters<typeof makeOverride>[0]) => makeOverride({ scope: 'case', caseId: model.id, ...over });

/** A setting's row: its labelled group, or the tax table row it heads (FAT-155), which holds the year columns too. */
const setting = (label: string) => {
  const g = screen.getByRole('group', { name: label });
  return within(g.closest('tr') ?? g);
};
const openTab = (name: string) => fireEvent.click(screen.getByRole('tab', { name: new RegExp(`^${name}`) }));
const dialog = () => within(screen.getByRole('dialog'));
const type = (label: string, value: string) => fireEvent.change(dialog().getByLabelText(label), { target: { value } });
const pick = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

async function openSettings(d: FakeData = data()) {
  const fake = renderCashFlow('/cash-flow/settings', d);
  await screen.findByRole('heading', { name: 'Settings' });
  return fake;
}
async function openAssumptions(d: FakeData = data(), scenarioId = base.id) {
  const fake = renderCashFlow(`/cash-flow/cases/${model.id}/scenarios/${scenarioId}/assumptions`, d);
  await screen.findByRole('group', { name: 'CPI inflation' });
  return fake;
}

describe('helpers', () => {
  const cpi = CONFIG_REGISTRY['economic.cpi'];
  it('rates are typed in % and stored as fractions', () => {
    expect(parseInput(cpi, '2.5')).toEqual({ value: 0.025 });
    expect(parseInput(cpi, ' 3 % ')).toEqual({ value: 0.03 });
    expect(toInput('rate', 0.025)).toBe('2.5');
    expect(parseInput(cpi, '25')).toEqual({ error: 'CPI inflation must be between -20% and 20%' });
    expect(parseInput(cpi, 'abc')).toEqual({ error: 'Enter a number' });
  });
  it('money accepts £ and commas; flags are yes/no', () => {
    expect(parseInput(CONFIG_REGISTRY['incomeTax.personalAllowance'], '£13,000')).toEqual({ value: 13000 });
    expect(parseInput(CONFIG_REGISTRY['iht.pensionsInEstate'], 'no')).toEqual({ value: 0 });
    expect(toInput('flag', 1)).toBe('yes');
  });
  it('explains the allowed range', () => {
    expect(allowedText(cpi)).toBe('Allowed: -20% to 20%');
    expect(allowedText(CONFIG_REGISTRY['pensions.normalMinimumPensionAge'])).toBe('Allowed: 16 to 100, whole numbers');
  });
  it('groups: economic assumptions first, then the tax groups', () => {
    const g = settingGroups();
    expect(g[0]).toMatchObject({ name: 'Economic assumptions', kind: 'economic' });
    expect(g[0].keys).toContain('economic.tripleLockMinimum');
    // the risk levels' growth rates (FAT-171) are economic assumptions of their own
    expect(g[1]).toMatchObject({ name: 'Risk levels', kind: 'economic' });
    expect(g[1].keys).toEqual(['economic.riskReturn1', 'economic.riskReturn2', 'economic.riskReturn3', 'economic.riskReturn4', 'economic.riskReturn5', 'economic.riskReturn6', 'economic.riskReturn7']);
    // the shortfall funding settings (FAT-113)
    expect(g[2]).toMatchObject({ name: 'Shortfall funding', kind: 'economic' });
    expect(g.slice(3).every((x) => x.kind === 'tax')).toBe(true);
    expect(g.flatMap((x) => x.keys)).toHaveLength(Object.keys(CONFIG_REGISTRY).length);
  });
});

describe('tabs (FAT-155)', () => {
  it('every setting group is on exactly one tab: Economic, Income tax, National Insurance, the rest under Other tax', () => {
    const tabs = settingsTabs();
    expect(tabs.map((t) => t.label)).toEqual(['Economic', 'Income tax', 'National Insurance', 'Other tax', 'Life expectancy', 'Overrides']);
    // Shortfall funding gets its own section with the Draw order work (FAT-113); until then it's on no tab
    expect(tabs.flatMap((t) => t.groups.map((g) => g.name)).sort()).toEqual(settingGroups().map((g) => g.name).filter((n) => n !== 'Shortfall funding').sort());
    expect(tabs[3].groups.map((g) => g.name)).toContain('Capital gains tax');
    expect(tabOfKey('incomeTax.personalAllowance').id).toBe('incomeTax');
    expect(tabOfKey('isa.annualLimit').id).toBe('otherTax');
  });

  it('"After that" gives the projection rule, or the rule or override that applies', () => {
    const r = resolveForLevel({ level: 'global', caseId: null, scenarioId: null }, [], 2026, 10);
    expect(afterText(r.years[6], 'incomeTax.personalAllowance')).toBe('CPI');
    const ruled = resolveForLevel({ level: 'global', caseId: null, scenarioId: null }, [makeOverride({ key: 'isa.annualLimit', value: 0, uprateBy: 'cpi', fromTaxYear: 2028 })], 2026, 10);
    expect(afterText(ruled.years[6], 'isa.annualLimit')).toBe('Rises with CPI');
    const fixed = resolveForLevel({ level: 'global', caseId: null, scenarioId: null }, [makeOverride({ key: 'incomeTax.personalAllowance', value: 13_000 })], 2026, 10);
    expect(afterText(fixed.years[6], 'incomeTax.personalAllowance')).toBe('Adviser default');
    expect(afterText(undefined, 'incomeTax.personalAllowance')).toBe('');
  });
});

describe('adviser defaults (Settings page)', () => {
  it('is linked from the account menu', async () => {
    renderCashFlow('/cash-flow', data());
    fireEvent.click(within(await openAccountMenu()).getByRole('menuitem', { name: 'Adviser settings' }));
    await waitFor(() => expect(currentPath()).toBe('/cash-flow/settings'));
  });

  it('shows each setting with its value and source', async () => {
    await openSettings();
    expect(setting('CPI inflation').getByText('2%')).toBeTruthy();
    expect(setting('CPI inflation').getByText('Default: Bank of England inflation target')).toBeTruthy();
    expect(setting('RPI inflation').getByText('Changes in later years')).toBeTruthy();
    openTab('Income tax');
    expect(setting('Personal allowance').getAllByText('£12,570')[0]).toBeTruthy();
    expect(setting('Personal allowance').getByText(/^Legislated: /)).toBeTruthy();
    expect(screen.queryByRole('tab', { name: 'Life expectancy' })).toBeNull(); // set per case
  });

  it('saves an adviser default for all years, shows it, and removes it', async () => {
    const fake = await openSettings();
    fireEvent.click(screen.getByRole('button', { name: 'Override CPI inflation' }));
    expect(dialog().getByText('Allowed: -20% to 20%')).toBeTruthy();
    type('Value (%)', '2.5');
    fireEvent.click(dialog().getByRole('button', { name: 'Save override' }));
    await waitFor(() => expect(setting('CPI inflation').getByText('2.5%')).toBeTruthy());
    expect(fake.repo.overrides.set).toHaveBeenCalledWith({
      scope: 'global', caseId: null, scenarioId: null, key: 'economic.cpi', value: 0.025, fromTaxYear: null, toTaxYear: null, note: null, uprateBy: null,
    });
    expect(setting('CPI inflation').getByText('Adviser default, all years')).toBeTruthy();

    fireEvent.click(setting('CPI inflation').getByRole('button', { name: 'Remove override: all years' }));
    await waitFor(() => expect(setting('CPI inflation').getByText('2%')).toBeTruthy());
    expect(fake.db.overrides).toHaveLength(0);
  });

  it('refuses a value out of range without saving', async () => {
    const fake = await openSettings();
    fireEvent.click(screen.getByRole('button', { name: 'Override CPI inflation' }));
    type('Value (%)', '30');
    fireEvent.click(dialog().getByRole('button', { name: 'Save override' }));
    expect(await dialog().findByText('CPI inflation must be between -20% and 20%')).toBeTruthy();
    expect(fake.repo.overrides.set).not.toHaveBeenCalled();
  });

  it('a new override replaces this level’s value for those years (no clash)', async () => {
    const fake = await openSettings(data({ overrides: [makeOverride({ key: 'economic.cpi', value: 0.025 })] }));
    fireEvent.click(screen.getByRole('button', { name: 'Override CPI inflation' }));
    expect(dialog().getByText('Replaces any override already set at this level for those years.')).toBeTruthy();
    type('Value (%)', '3');
    fireEvent.change(dialog().getByLabelText('Applies to'), { target: { value: 'from' } });
    type('From tax year', '2030');
    fireEvent.click(dialog().getByRole('button', { name: 'Save override' }));
    await waitFor(() => expect(fake.db.overrides.map((o) => [o.fromTaxYear, o.toTaxYear, o.value])).toEqual(expect.arrayContaining([[null, 2029, 0.025], [2030, null, 0.03]])));
    expect(fake.db.overrides).toHaveLength(2);
  });

  it('shows a database refusal in the dialog', async () => {
    const fake = await openSettings();
    fake.repo.overrides.set.mockRejectedValueOnce(new RepositoryError('permission', "You don't have permission to do that."));
    fireEvent.click(screen.getByRole('button', { name: 'Override CPI inflation' }));
    type('Value (%)', '3');
    fireEvent.click(dialog().getByRole('button', { name: 'Save override' }));
    expect(await dialog().findByText("You don't have permission to do that.")).toBeTruthy();
  });

  it('overrides a yes/no tax setting', async () => {
    const fake = await openSettings();
    openTab('Other tax');
    fireEvent.click(screen.getByRole('button', { name: 'Override Unused pension funds and death benefits in the estate' }));
    type('Value', 'no');
    fireEvent.change(dialog().getByLabelText('Applies to'), { target: { value: 'from' } });
    type('From tax year', '2028');
    fireEvent.click(dialog().getByRole('button', { name: 'Save override' }));
    await waitFor(() =>
      expect(fake.repo.overrides.set).toHaveBeenCalledWith(expect.objectContaining({ key: 'iht.pensionsInEstate', value: 0, fromTaxYear: 2028, toTaxYear: null })),
    );
  });

  it('lists overrides that can’t be used and lets you remove them', async () => {
    const fake = await openSettings(data({ overrides: [makeOverride({ key: 'economic.gdp', value: 0.02 })] }));
    const alert = within(screen.getByRole('alert'));
    expect(alert.getByText('economic.gdp')).toBeTruthy();
    expect(alert.getByText(/Unknown setting/)).toBeTruthy();
    fireEvent.click(alert.getByRole('button', { name: 'Remove economic.gdp' }));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(fake.db.overrides).toHaveLength(0);
  });
});

describe('case and scenario assumptions', () => {
  it('is reached from the sidebar, and goes back to the chart', async () => {
    renderCashFlow(`/cash-flow/cases/${model.id}/scenarios/${base.id}`, data());
    fireEvent.click(await screen.findByRole('link', { name: 'Settings and assumptions' }));
    await screen.findByRole('group', { name: 'CPI inflation' });
    expect(currentPath()).toBe(`/cash-flow/cases/${model.id}/scenarios/${base.id}/assumptions`);
    fireEvent.click(screen.getByRole('link', { name: '← Back to the cash flow' }));
    await waitFor(() => expect(currentPath()).toBe(`/cash-flow/cases/${model.id}/scenarios/${base.id}`));
  });

  it('starts at case level, says it affects every scenario, and has a Life expectancy tab', async () => {
    await openAssumptions();
    const levels = within(screen.getByRole('navigation', { name: 'Settings for' }));
    expect(levels.getAllByRole('button').map((b) => b.textContent)).toEqual(['Your defaultsEvery client', 'Model 2026This case', 'BaseThis scenario']);
    expect(levels.getByRole('button', { name: /This case/ }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText(/apply to every scenario in Model 2026/)).toBeTruthy();
    openTab('Life expectancy');
    expect(screen.getByRole('region', { name: 'Life expectancy' })).toBeTruthy();
  });

  it('can edit your defaults from inside a client', async () => {
    const fake = await openAssumptions();
    fireEvent.click(screen.getByRole('button', { name: /Your defaults/ }));
    expect(currentSearch()).toBe('?level=defaults');
    expect(screen.getByText(/used by every client/)).toBeTruthy();
    expect(screen.queryByRole('tab', { name: 'Life expectancy' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Override CPI inflation' }));
    type('Value (%)', '2.5');
    fireEvent.click(dialog().getByRole('button', { name: 'Save override' }));
    await waitFor(() => expect(fake.repo.overrides.set).toHaveBeenCalledWith(expect.objectContaining({ scope: 'global', caseId: null, scenarioId: null, value: 0.025 })));
  });

  it('shows what a case inherits from the adviser default', async () => {
    await openAssumptions(data({ overrides: [makeOverride({ key: 'economic.cpi', value: 0.025 })] }));
    expect(setting('CPI inflation').getByText('2.5%')).toBeTruthy();
    expect(setting('CPI inflation').getByText('Inherited: Adviser default, all years')).toBeTruthy();
  });

  it('a case override from a tax year onwards; the year picker shows each year', async () => {
    const fake = await openAssumptions();
    fireEvent.click(screen.getByRole('button', { name: 'Override CPI inflation' }));
    type('Value (%)', '3');
    fireEvent.change(dialog().getByLabelText('Applies to'), { target: { value: 'from' } });
    type('From tax year', '2028');
    type('Note (optional)', 'Sticky inflation');
    fireEvent.click(dialog().getByRole('button', { name: 'Save override' }));
    await waitFor(() => expect(setting('CPI inflation').getByText('Changes in later years')).toBeTruthy());
    expect(fake.repo.overrides.set).toHaveBeenCalledWith({
      scope: 'case', caseId: model.id, scenarioId: null, key: 'economic.cpi', value: 0.03, fromTaxYear: 2028, toTaxYear: null, note: 'Sticky inflation', uprateBy: null,
    });
    expect(setting('CPI inflation').getByText('2%')).toBeTruthy(); // 2026/27
    pick('Show values for', '2028');
    expect(setting('CPI inflation').getByText('3%')).toBeTruthy();
    expect(setting('CPI inflation').getByText('Case override from 2028/29 (Sticky inflation)')).toBeTruthy();
  });

  it('a scenario inherits the case, and can override one year', async () => {
    const fake = await openAssumptions(data({ overrides: [caseRow({ key: 'economic.cpi', value: 0.03, fromTaxYear: 2028 })] }), early.id);
    fireEvent.click(screen.getByRole('button', { name: /This scenario/ }));
    expect(currentSearch()).toBe('?level=scenario');
    expect(screen.getByText(/only in Retire at 60/)).toBeTruthy();
    pick('Show values for', '2028');
    expect(setting('CPI inflation').getByText('Inherited: Case override from 2028/29')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Override CPI inflation' }));
    type('Value (%)', '4');
    fireEvent.change(dialog().getByLabelText('Applies to'), { target: { value: 'only' } });
    fireEvent.click(dialog().getByRole('button', { name: 'Save override' }));
    await waitFor(() => expect(setting('CPI inflation').getByText('4%')).toBeTruthy());
    expect(fake.repo.overrides.set).toHaveBeenCalledWith(
      expect.objectContaining({ scope: 'scenario', caseId: model.id, scenarioId: early.id, fromTaxYear: 2028, toTaxYear: 2028, value: 0.04 }),
    );
    // the case level still shows its own value
    fireEvent.click(screen.getByRole('button', { name: /This case/ }));
    expect(setting('CPI inflation').getByText('3%')).toBeTruthy();
  });

  it('edits an existing override and removing it falls back to the inherited value', async () => {
    const row = caseRow({ key: 'incomeTax.personalAllowance', value: 13000, fromTaxYear: 2026, toTaxYear: 2026 });
    const fake = await openAssumptions(data({ overrides: [makeOverride({ key: 'incomeTax.personalAllowance', value: 12800 }), row] }));
    openTab('Income tax');
    expect(setting('Personal allowance').getByText('£13,000')).toBeTruthy();
    fireEvent.click(setting('Personal allowance').getByRole('button', { name: 'Edit override: 2026/27 only' }));
    expect((dialog().getByLabelText('Value (£)') as HTMLInputElement).value).toBe('13000');
    type('Value (£)', '13500');
    fireEvent.click(dialog().getByRole('button', { name: 'Save override' }));
    await waitFor(() => expect(setting('Personal allowance').getByText('£13,500')).toBeTruthy());
    expect(fake.repo.overrides.update).toHaveBeenCalledWith(row.id, { value: 13500, fromTaxYear: 2026, toTaxYear: 2026, note: null });

    fireEvent.click(setting('Personal allowance').getByRole('button', { name: 'Remove override: 2026/27 only' }));
    await waitFor(() => expect(setting('Personal allowance').getAllByText('£12,800')).toHaveLength(6)); // every year shown
    expect(setting('Personal allowance').getByText('Inherited: Adviser default, all years')).toBeTruthy();
  });
});

describe('uprating rules in the simple view (FAT-145)', () => {
  it('£ figures say how they rise; a rule from 2028/29 makes the ISA limit rise with CPI', async () => {
    const fake = await openAssumptions();
    openTab('Other tax');
    expect(setting('ISA subscription limit').getByText('Shipped: Unchanged after 2027/28')).toBeTruthy();
    expect(screen.queryByText('Shipped: Rises with', { exact: false, selector: '[aria-label="CPI inflation"] *' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Override ISA subscription limit' }));
    type('What to change', 'rule');
    expect(dialog().queryByLabelText('Rate (% a year)')).toBeNull(); // CPI needs no rate
    expect(dialog().getByText(/Rounded to the nearest £1 each year/)).toBeTruthy();
    type('Applies to', 'from');
    type('From tax year', '2028');
    fireEvent.click(dialog().getByRole('button', { name: 'Save override' }));
    await waitFor(() => expect(setting('ISA subscription limit').getByText('From 2028/29: rises with CPI')).toBeTruthy());
    expect(fake.repo.overrides.set).toHaveBeenCalledWith({
      scope: 'case', caseId: model.id, scenarioId: null, key: 'isa.annualLimit', value: 0, fromTaxYear: 2028, toTaxYear: null, note: null, uprateBy: 'cpi',
    });
    pick('Show values for', '2030');
    expect(setting('ISA subscription limit').getByText('£21,224')).toBeTruthy();
    expect(setting('ISA subscription limit').getByText('Case rule from 2028/29: CPI')).toBeTruthy();
  });

  it('a fixed rate is checked, and editing a rule can change its method; rates and flags have no rule option', async () => {
    const fake = await openAssumptions(data({ overrides: [caseRow({ key: 'isa.annualLimit', value: 0, uprateBy: 'cpi', fromTaxYear: 2029 })] }));
    openTab('Other tax');
    fireEvent.click(setting('ISA subscription limit').getByRole('button', { name: 'Edit rule: from 2029/30' }));
    expect((dialog().getByLabelText('What to change') as HTMLSelectElement).disabled).toBe(true);
    type('Rises with', 'fixed');
    type('Rate (% a year)', '30');
    fireEvent.click(dialog().getByRole('button', { name: 'Save override' }));
    expect(await dialog().findByText('Rate must be between -20% and 20% a year')).toBeTruthy();
    type('Rate (% a year)', '3');
    fireEvent.click(dialog().getByRole('button', { name: 'Save override' }));
    await waitFor(() => expect(setting('ISA subscription limit').getByText('From 2029/30: rises 3% a year')).toBeTruthy());
    expect(fake.repo.overrides.update).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ value: 0.03, uprateBy: 'fixed' }));

    openTab('Economic');
    fireEvent.click(screen.getByRole('button', { name: 'Override CPI inflation' }));
    expect(dialog().queryByLabelText('What to change')).toBeNull();
  });

  it('warns when a rule replaces published figures', async () => {
    await openAssumptions();
    openTab('Income tax');
    fireEvent.click(screen.getByRole('button', { name: 'Override Personal allowance' }));
    type('What to change', 'rule');
    type('Applies to', 'from');
    type('From tax year', '2028');
    expect(dialog().getByText('This replaces the published figures for 2028/29 to 2030/31.')).toBeTruthy();
    expect(dialog().getByText(/Rounded up to the next £10 each year/)).toBeTruthy();
  });
});

describe('tax tables and the Overrides tab (FAT-155)', () => {
  it('a row per figure, a column per year from the year chosen, then what happens after', async () => {
    await openAssumptions();
    openTab('Income tax');
    const table = within(screen.getByRole('table', { name: 'Income tax' }));
    expect(table.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Income tax', '2026/27', '2027/28', '2028/29', '2029/30', '2030/31', '2031/32', 'After that']);
    expect(setting('Personal allowance').getByRole('button', { name: 'Personal allowance, 2031/32: £12,830' })).toBeTruthy();
    expect(setting('Personal allowance').getByText('CPI')).toBeTruthy();
    pick('Show values for', '2030');
    expect(table.getAllByRole('columnheader')[1].textContent).toBe('2030/31');
  });

  it('clicking a figure overrides it from that year', async () => {
    const fake = await openAssumptions();
    openTab('Income tax');
    fireEvent.click(screen.getByRole('button', { name: 'Personal allowance, 2028/29: £12,570' }));
    expect((dialog().getByLabelText('Applies to') as HTMLSelectElement).value).toBe('from');
    expect((dialog().getByLabelText('From tax year') as HTMLSelectElement).value).toBe('2028');
    expect((dialog().getByLabelText('Value (£)') as HTMLInputElement).value).toBe('12570');
    type('Value (£)', '13000');
    fireEvent.click(dialog().getByRole('button', { name: 'Save override' }));
    await waitFor(() => expect(fake.repo.overrides.set).toHaveBeenCalledWith(expect.objectContaining({
      scope: 'case', key: 'incomeTax.personalAllowance', value: 13_000, fromTaxYear: 2028, toTaxYear: null,
    })));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Personal allowance, 2028/29: £13,000' }).className).toMatch(/font-semibold/));
  });

  it('Overrides lists what is set at this level and what it inherits; edit, remove and go to the setting', async () => {
    const mine = caseRow({ key: 'incomeTax.personalAllowance', value: 13000, fromTaxYear: 2026, toTaxYear: 2026, note: 'Test' });
    const fake = await openAssumptions(data({ overrides: [makeOverride({ key: 'economic.cpi', value: 0.025 }), mine] }));
    expect(screen.getByRole('tab', { name: 'Overrides (1)' })).toBeTruthy();
    openTab('Overrides');
    const here = within(screen.getByRole('region', { name: 'Set at this level (This case)' }));
    expect(here.getByRole('listitem', { name: 'Personal allowance' }).textContent).toContain('2026/27 only: £13,000 · Test');
    const inherited = within(screen.getByRole('region', { name: 'Inherited' }));
    expect(inherited.getByRole('listitem', { name: 'CPI inflation' }).textContent).toContain('All years: 2.5%');

    fireEvent.click(here.getByRole('button', { name: 'Edit Personal allowance override: 2026/27 only' }));
    expect((dialog().getByLabelText('Value (£)') as HTMLInputElement).value).toBe('13000');
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });

    fireEvent.click(here.getByRole('button', { name: 'Personal allowance' }));
    expect(screen.getByRole('tab', { name: 'Income tax' }).getAttribute('aria-selected')).toBe('true');
    openTab('Overrides');
    fireEvent.click(within(screen.getByRole('region', { name: 'Set at this level (This case)' })).getByRole('button', { name: 'Remove Personal allowance override: 2026/27 only' }));
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Overrides (0)' })).toBeTruthy());
    expect(fake.db.overrides).toHaveLength(1);
  });
});
