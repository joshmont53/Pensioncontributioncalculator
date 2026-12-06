// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { CONFIG_REGISTRY } from '@calc/core/cashflow';
import { RepositoryError } from '../src/app/cashflow/data/errors';
import { allowedText, parseInput, settingGroups, toInput } from '../src/app/cashflow/settings';
import { makeCase, makeClient, makeOverride, makePerson, makeScenario, type FakeData } from './cashflow/fakeRepository';
import { currentPath, openAccountMenu, renderCashFlow } from './cashflow/renderCashFlow';

// FAT-51: the settings panel (simple view) at adviser, case and scenario level.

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

const setting = (label: string) => within(screen.getByRole('group', { name: label }));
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
    expect(g.slice(1).every((x) => x.kind === 'tax')).toBe(true);
    expect(g.flatMap((x) => x.keys)).toHaveLength(Object.keys(CONFIG_REGISTRY).length);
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
    expect(setting('Personal allowance').getByText('£12,570')).toBeTruthy();
    expect(setting('Personal allowance').getByText(/^Legislated: /)).toBeTruthy();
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
  it('is reached from the sidebar, and a scenario there goes back to its chart', async () => {
    await openAssumptions();
    expect(screen.getByRole('link', { name: 'Settings and assumptions' }).getAttribute('aria-current')).toBe('page');
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Scenarios' })).getByRole('link', { name: /^Base/ }));
    await waitFor(() => expect(currentPath()).toBe(`/cash-flow/cases/${model.id}/scenarios/${base.id}`));
  });

  it('starts at case level, warns it affects every scenario, and shows life expectancy', async () => {
    await openAssumptions();
    expect(screen.getByRole('button', { name: 'This case' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText(/apply to every scenario in Model 2026/)).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Life expectancy' })).toBeTruthy();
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
    fireEvent.click(screen.getByRole('button', { name: 'This scenario' }));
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
    fireEvent.click(screen.getByRole('button', { name: 'This case' }));
    expect(setting('CPI inflation').getByText('3%')).toBeTruthy();
  });

  it('edits an existing override and removing it falls back to the inherited value', async () => {
    const row = caseRow({ key: 'incomeTax.personalAllowance', value: 13000, fromTaxYear: 2026, toTaxYear: 2026 });
    const fake = await openAssumptions(data({ overrides: [makeOverride({ key: 'incomeTax.personalAllowance', value: 12800 }), row] }));
    expect(setting('Personal allowance').getByText('£13,000')).toBeTruthy();
    fireEvent.click(setting('Personal allowance').getByRole('button', { name: 'Edit override: 2026/27 only' }));
    expect((dialog().getByLabelText('Value (£)') as HTMLInputElement).value).toBe('13000');
    type('Value (£)', '13500');
    fireEvent.click(dialog().getByRole('button', { name: 'Save override' }));
    await waitFor(() => expect(setting('Personal allowance').getByText('£13,500')).toBeTruthy());
    expect(fake.repo.overrides.update).toHaveBeenCalledWith(row.id, { value: 13500, fromTaxYear: 2026, toTaxYear: 2026, note: null });

    fireEvent.click(setting('Personal allowance').getByRole('button', { name: 'Remove override: 2026/27 only' }));
    await waitFor(() => expect(setting('Personal allowance').getByText('£12,800')).toBeTruthy());
    expect(setting('Personal allowance').getByText('Inherited: Adviser default, all years')).toBeTruthy();
  });
});

describe('uprating rules in the simple view (FAT-145)', () => {
  it('£ figures say how they rise; a rule from 2028/29 makes the ISA limit rise with CPI', async () => {
    const fake = await openAssumptions();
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

    fireEvent.click(screen.getByRole('button', { name: 'Override CPI inflation' }));
    expect(dialog().queryByLabelText('What to change')).toBeNull();
  });

  it('warns when a rule replaces published figures', async () => {
    await openAssumptions();
    fireEvent.click(screen.getByRole('button', { name: 'Override Personal allowance' }));
    type('What to change', 'rule');
    type('Applies to', 'from');
    type('From tax year', '2028');
    expect(dialog().getByText('This replaces the published figures for 2028/29 to 2030/31.')).toBeTruthy();
    expect(dialog().getByText(/Rounded up to the next £10 each year/)).toBeTruthy();
  });
});
