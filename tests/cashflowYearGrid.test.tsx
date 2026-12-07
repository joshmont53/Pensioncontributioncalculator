// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { resolveConfig } from '@calc/core/cashflow';
import { cellState, resolveForLevel } from '../src/app/cashflow/settings';
import { makeCase, makeClient, makeOverride, makePerson, makeScenario, type FakeData } from './cashflow/fakeRepository';
import { renderCashFlow } from './cashflow/renderCashFlow';

// FAT-52: the year-by-year grid.

afterEach(cleanup);

const household = makeClient({ name: 'Smith household' });
const ann = makePerson(household.id, { firstName: 'Ann', isClient: true, sex: 'female', dateOfBirth: '1965-04-06' });
const model = makeCase(household.id, { name: 'Model 2026', valuationDate: '2026-12-01', startTaxYear: 2026 });
const base = makeScenario(model.id, { name: 'Base' });
const data = (over: Partial<FakeData> = {}): FakeData => ({
  clients: [{ ...household }], people: [{ ...ann }], cases: [{ ...model }], scenarios: [{ ...base }], ...over,
});
const caseCtx = { level: 'case' as const, caseId: model.id, scenarioId: base.id };
const caseRow = (over: Parameters<typeof makeOverride>[0]) => makeOverride({ scope: 'case', caseId: model.id, ...over });

const grid = () => within(screen.getByRole('table', { name: 'Year-by-year settings' }));
const cell = (label: string, year: string) => grid().getByRole('button', { name: new RegExp(`^${label}, ${year.replace('/', '\\/')}: `) });
const editor = () => within(screen.getByRole('dialog'));
/** Settings tabs (FAT-155): the grid shows the open tab's settings. */
const openTab = (name: string) => fireEvent.click(screen.getByRole('tab', { name }));

async function openGrid(d: FakeData = data()) {
  const fake = renderCashFlow(`/cash-flow/cases/${model.id}/scenarios/${base.id}/assumptions`, d);
  await screen.findByRole('group', { name: 'CPI inflation' });
  fireEvent.click(screen.getByRole('button', { name: 'Year by year' }));
  await screen.findByRole('table', { name: 'Year-by-year settings' });
  return fake;
}
function edit(label: string, year: string, value: string) {
  fireEvent.click(cell(label, year));
  fireEvent.change(editor().getByLabelText(/^Value/), { target: { value } });
}

describe('cellState', () => {
  const overrides = [makeOverride({ key: 'economic.cpi', value: 0.025 }), caseRow({ key: 'economic.cpi', value: 0.04, fromTaxYear: 2027, toTaxYear: 2027, note: 'Spike' })];
  const r = resolveForLevel(caseCtx, overrides, 2026, 5);
  const at = (y: number) => r.years.find((x) => x.year === y)!;
  it('own, inherited and default cells', () => {
    expect(cellState(at(2027), 'economic.cpi', 'case', overrides, caseCtx)).toEqual({
      text: '4%', kind: 'own', source: 'Case override, 2027/28 only (Spike)', own: { fromTaxYear: 2027, toTaxYear: 2027, note: 'Spike', value: 0.04, uprateBy: null },
    });
    expect(cellState(at(2026), 'economic.cpi', 'case', overrides, caseCtx)).toMatchObject({ text: '2.5%', kind: 'inherited', source: 'Adviser default, all years' });
    expect(cellState(at(2026), 'economic.rpi', 'case', overrides, caseCtx)).toMatchObject({ text: '3%', kind: 'default' });
  });
  it('a level never sees the overrides above it', () => {
    const scen = makeOverride({ scope: 'scenario', caseId: model.id, scenarioId: base.id, key: 'economic.cpi', value: 0.09 });
    expect(resolveForLevel(caseCtx, [scen], 2026, 1).years[0].values['economic.cpi']).toBe(0.02);
    expect(resolveConfig({ fromYear: 2026, toYear: 2026, overrides: [scen], caseId: model.id, scenarioId: base.id }).years[0].values['economic.cpi']).toBe(0.09);
  });
});

describe('year-by-year grid', () => {
  it('years as rows, settings as columns: 20 years of economic assumptions by default; filters and years to show', async () => {
    await openGrid();
    const headers = grid().getAllByRole('columnheader').map((h) => h.textContent);
    expect(headers[0]).toBe('Tax year');
    expect(headers).toContain('CPI inflation');
    expect(headers).not.toContain('Personal allowance');
    const years = grid().getAllByRole('rowheader').map((h) => h.textContent);
    expect(years).toHaveLength(20);
    expect(years[0]).toBe('2026/27');
    expect(years.at(-1)).toBe('2045/46');

    fireEvent.change(screen.getByLabelText('Years to show'), { target: { value: '10' } });
    expect(grid().getAllByRole('rowheader')).toHaveLength(10);
    openTab('Income tax');
    expect(grid().getByRole('columnheader', { name: 'Personal allowance' })).toBeTruthy();
    expect(grid().queryByRole('columnheader', { name: 'CPI inflation' })).toBeNull();
  });

  it('"All on this tab" names each group above its columns', async () => {
    await openGrid();
    openTab('Other tax');
    expect(screen.getByRole('button', { name: 'Year by year' }).getAttribute('aria-pressed')).toBe('true'); // the view stays on
    fireEvent.change(screen.getByLabelText('Show'), { target: { value: 'all' } });
    expect(grid().getByRole('columnheader', { name: 'Capital gains tax' })).toBeTruthy();
    expect(grid().getByRole('columnheader', { name: 'ISAs' })).toBeTruthy();
    expect(grid().queryByRole('columnheader', { name: 'Income tax' })).toBeNull();
    expect(grid().queryByRole('columnheader', { name: 'CPI inflation' })).toBeNull();
  });

  it('example: CPI 4% in 2027/28 only', async () => {
    const fake = await openGrid();
    edit('CPI inflation', '2027/28', '4');
    fireEvent.click(editor().getByRole('button', { name: 'This year only' }));
    await waitFor(() => expect(cell('CPI inflation', '2027/28').textContent).toBe('4%'));
    expect(fake.repo.overrides.set).toHaveBeenCalledWith({
      scope: 'case', caseId: model.id, scenarioId: null, key: 'economic.cpi', value: 0.04, fromTaxYear: 2027, toTaxYear: 2027, note: null,
    });
    expect(cell('CPI inflation', '2027/28').getAttribute('data-kind')).toBe('own');
    expect(cell('CPI inflation', '2027/28').getAttribute('title')).toBe('Case override, 2027/28 only');
    expect(cell('CPI inflation', '2028/29').textContent).toBe('2%');
    expect(cell('CPI inflation', '2028/29').getAttribute('data-kind')).toBe('default');
  });

  it('example: PA £13,000 for 2031/32 only, then back to the usual path (FAT-147)', async () => {
    await openGrid();
    openTab('Income tax');
    edit('Personal allowance', '2031/32', '13000');
    expect(editor().getByText(/from 2032\/33 it goes back to £13,090/)).toBeTruthy();
    fireEvent.click(editor().getByRole('button', { name: 'This year only' }));
    await waitFor(() => expect(cell('Personal allowance', '2031/32').textContent).toBe('£13,000'));
    expect(cell('Personal allowance', '2032/33').textContent).toBe('£13,090'); // the usual £12,830 × 1.02, up to £10
    expect(cell('Personal allowance', '2032/33').getAttribute('title')).toBe('Projected: CPI');
  });

  it('example: PA unfrozen from 2031/32 at £13,000, then CPI: a value for the year plus a rule from the next', async () => {
    await openGrid();
    openTab('Income tax');
    edit('Personal allowance', '2031/32', '13000');
    fireEvent.click(editor().getByRole('button', { name: 'This year only' }));
    await waitFor(() => expect(cell('Personal allowance', '2031/32').textContent).toBe('£13,000'));
    fireEvent.click(cell('Personal allowance', '2032/33'));
    fireEvent.change(editor().getByLabelText('Rises with'), { target: { value: 'cpi' } });
    fireEvent.click(editor().getByRole('button', { name: 'Apply from this year onwards' }));
    await waitFor(() => expect(cell('Personal allowance', '2032/33').textContent).toBe('£13,260')); // £13,000 × 1.02, up to £10
    expect(cell('Personal allowance', '2033/34').textContent).toBe('£13,530');
    // the editor for the year before now says later years rise from it
    fireEvent.click(cell('Personal allowance', '2031/32'));
    expect(editor().getByText(/2032\/33 onwards rise from this value by the uprating rule/)).toBeTruthy();
  });

  it('fill forward from a year', async () => {
    const fake = await openGrid();
    edit('CPI inflation', '2030/31', '3');
    fireEvent.click(editor().getByRole('button', { name: 'From this year onwards' }));
    await waitFor(() => expect(cell('CPI inflation', '2045/46').textContent).toBe('3%'));
    expect(cell('CPI inflation', '2029/30').textContent).toBe('2%');
    expect(cell('CPI inflation', '2030/31').getAttribute('title')).toBe('Case override from 2030/31');
    expect(fake.repo.overrides.set).toHaveBeenCalledWith(expect.objectContaining({ fromTaxYear: 2030, toTaxYear: null, value: 0.03 }));
  });

  it('changing one year inside an override splits it', async () => {
    const fake = await openGrid(data({ overrides: [caseRow({ key: 'economic.cpi', value: 0.03, fromTaxYear: 2028 })] }));
    edit('CPI inflation', '2030/31', '4');
    fireEvent.click(editor().getByRole('button', { name: 'This year only' }));
    await waitFor(() => expect(cell('CPI inflation', '2030/31').textContent).toBe('4%'));
    expect(cell('CPI inflation', '2029/30').textContent).toBe('3%');
    expect(cell('CPI inflation', '2031/32').textContent).toBe('3%');
    expect(fake.db.overrides.map((o) => [o.fromTaxYear, o.toTaxYear, o.value]).sort()).toEqual([[2028, 2029, 0.03], [2030, 2030, 0.04], [2031, null, 0.03]]);
  });

  it('reset this year, or from this year onwards, back to the inherited value', async () => {
    const fake = await openGrid(data({ overrides: [caseRow({ key: 'economic.cpi', value: 0.03, fromTaxYear: 2028 })] }));
    fireEvent.click(cell('CPI inflation', '2030/31'));
    fireEvent.click(editor().getByRole('button', { name: 'Reset this year' }));
    await waitFor(() => expect(cell('CPI inflation', '2030/31').textContent).toBe('2%'));
    expect(cell('CPI inflation', '2030/31').getAttribute('data-kind')).toBe('default');
    expect(fake.repo.overrides.clear).toHaveBeenCalledWith({
      scope: 'case', caseId: model.id, scenarioId: null, key: 'economic.cpi', fromTaxYear: 2030, toTaxYear: 2030,
    });
    fireEvent.click(cell('CPI inflation', '2029/30'));
    fireEvent.click(editor().getByRole('button', { name: 'Reset from this year onwards' }));
    await waitFor(() => expect(cell('CPI inflation', '2031/32').textContent).toBe('2%'));
    expect(cell('CPI inflation', '2028/29').textContent).toBe('3%');
  });

  it('reset is only offered where this level has an override', async () => {
    await openGrid();
    fireEvent.click(cell('CPI inflation', '2026/27'));
    expect(editor().queryByRole('button', { name: 'Reset this year' })).toBeNull();
  });

  it('refuses out-of-range values in the editor', async () => {
    const fake = await openGrid();
    edit('CPI inflation', '2027/28', '40');
    fireEvent.click(editor().getByRole('button', { name: 'This year only' }));
    expect(await editor().findByText('CPI inflation must be between -20% and 20%')).toBeTruthy();
    expect(fake.repo.overrides.set).not.toHaveBeenCalled();
  });

  it('marks inherited cells at scenario level, and "Only overridden" hides the rest', async () => {
    await openGrid(data({ overrides: [caseRow({ key: 'economic.cpi', value: 0.03, fromTaxYear: 2028 })] }));
    fireEvent.click(screen.getByRole('button', { name: /This scenario/ }));
    expect(cell('CPI inflation', '2028/29').getAttribute('data-kind')).toBe('inherited');
    expect(cell('CPI inflation', '2028/29').getAttribute('title')).toBe('Case override from 2028/29');
    fireEvent.click(screen.getByLabelText('Only overridden'));
    expect(grid().getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Tax year', 'CPI inflation']);
  });

  it('the simple view shows what the grid saved', async () => {
    await openGrid();
    edit('CPI inflation', '2027/28', '4');
    fireEvent.click(editor().getByRole('button', { name: 'This year only' }));
    await waitFor(() => expect(cell('CPI inflation', '2027/28').textContent).toBe('4%'));
    fireEvent.click(screen.getByRole('button', { name: 'One year' }));
    expect(within(screen.getByRole('group', { name: 'CPI inflation' })).getByText('2027/28 only: 4%')).toBeTruthy();
  });
});

describe('uprating rules in the grid (FAT-145)', () => {
  /** A group on the Other tax tab. */
  const show = (group: string) => {
    openTab('Other tax');
    fireEvent.change(screen.getByLabelText('Show'), { target: { value: group } });
  };

  it('sets a rule from a year: the ISA limit rises 3% a year from £25,000', async () => {
    const fake = await openGrid(data({ overrides: [caseRow({ key: 'isa.annualLimit', value: 25000, fromTaxYear: 2028, toTaxYear: 2028 })] }));
    show('ISAs');
    fireEvent.click(cell('ISA subscription limit', '2029/30'));
    expect(editor().getByText('Shipped: Unchanged after 2027/28.')).toBeTruthy();
    fireEvent.change(editor().getByLabelText('Rises with'), { target: { value: 'fixed' } });
    fireEvent.change(editor().getByLabelText('Rate (% a year)'), { target: { value: '3' } });
    fireEvent.click(editor().getByRole('button', { name: 'Apply from this year onwards' }));
    await waitFor(() => expect(cell('ISA subscription limit', '2030/31').textContent).toBe('£26,523'));
    expect(fake.repo.overrides.set).toHaveBeenCalledWith(expect.objectContaining({ key: 'isa.annualLimit', fromTaxYear: 2029, toTaxYear: null, value: 0.03, uprateBy: 'fixed' }));
    expect(cell('ISA subscription limit', '2029/30').textContent).toBe('£25,750');
    expect(cell('ISA subscription limit', '2029/30').getAttribute('data-kind')).toBe('ownRule');
    expect(cell('ISA subscription limit', '2029/30').getAttribute('title')).toBe('Case rule from 2029/30: 3% a year');
    expect(cell('ISA subscription limit', '2028/29').getAttribute('data-kind')).toBe('own');
  });

  it('removes a rule from a year; rates have no rule section; scenario sees an inherited rule', async () => {
    const rule = caseRow({ key: 'isa.annualLimit', value: 0, uprateBy: 'cpi', fromTaxYear: 2028 });
    const fake = await openGrid(data({ overrides: [rule] }));
    expect(editorOf('CPI inflation', '2030/31').queryByText('Change how it rises from this year')).toBeNull();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    show('ISAs');
    fireEvent.click(cell('ISA subscription limit', '2030/31'));
    fireEvent.click(editor().getByRole('button', { name: 'Remove rule from this year onwards' }));
    // the rule now ends in 2029/30, so from 2030/31 the limit is back to its usual £20,000 (FAT-147)
    await waitFor(() => expect(cell('ISA subscription limit', '2031/32').textContent).toBe('£20,000'));
    expect(cell('ISA subscription limit', '2029/30').textContent).toBe('£20,808'); // the rule's last year: £20,400 × 1.02
    expect(fake.repo.overrides.clear).toHaveBeenCalledWith(expect.objectContaining({ key: 'isa.annualLimit', fromTaxYear: 2030, toTaxYear: null, rules: true }));

    fireEvent.click(screen.getByRole('button', { name: /This scenario/ }));
    await waitFor(() => expect(cell('ISA subscription limit', '2029/30').getAttribute('data-kind')).toBe('inheritedRule'));
  });
});

function editorOf(label: string, year: string) {
  fireEvent.click(cell(label, year));
  return editor();
}
