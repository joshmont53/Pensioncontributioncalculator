// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { dcPensionSummary } from '../src/app/cashflow/dcPensions';
import { fakeRepository, makeCase, makeClient, makeDcPension, makePerson, makeProfile, makeScenario, type FakeData } from './cashflow/fakeRepository';
import { renderCashFlow } from './cashflow/renderCashFlow';

// FAT-67: defined contribution pensions in the Pensions section, and their year in the drill-down.

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-05T12:00:00Z'));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const household = makeClient({ name: 'Smith household' });
const ann = makePerson(household.id, { firstName: 'Ann', lastName: 'Smith', isClient: true, dateOfBirth: '1975-06-15', sex: 'female' });
const model = makeCase(household.id, { name: 'Model 2026', startTaxYear: 2026, valuationDate: '2026-06-01' });
const base = makeScenario(model.id);

const data = (over: Partial<FakeData> = {}): FakeData => ({
  clients: [{ ...household }], people: [{ ...ann }], cases: [{ ...model }], scenarios: [{ ...base }],
  profiles: [makeProfile(model, ann.id, { ageAtDeath: 90 })], ...over,
});
const at = `/cash-flow/cases/${model.id}/scenarios/${base.id}`;
const set = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const form = () => screen.getByRole('form');
/** FAT-187: Add pension opens the panel; the tile picks the type. */
async function addPot() {
  fireEvent.click(within(await screen.findByRole('region', { name: 'Pensions' })).getByRole('button', { name: 'Add pension' }));
  fireEvent.click(within(screen.getByRole('group', { name: 'What are you adding?' })).getByRole('button', { name: /^Defined contribution/ }));
}
const pick = (group: string, option: string) => fireEvent.click(within(screen.getByRole('group', { name: group })).getByRole('button', { name: option }));
const save = (name = 'Add pension') => fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name }));

describe('helpers', () => {
  it('summarise a pot', () => {
    expect(dcPensionSummary(makeDcPension(model, ann.id))).toBe('Personal pension · £200,000 (1 June 2026) · grows at the risk 4 setting');
    expect(dcPensionSummary(makeDcPension(model, ann.id, { fundValue: 250_000, crystallisedValue: 40_000, pensionType: 'sipp', growthRate: 0.06, annualCharge: 0.0075, tfcRate: 0.4, protectedPensionAge: 55 })))
      .toBe('SIPP · £250,000 (1 June 2026), £40,000 crystallised · grows 6% a year · charges 0.75% a year · protected tax-free cash 40% · protected pension age 55');
  });
});

describe('the Pensions section', () => {
  it('adds a pot with its own growth, a charge and part already crystallised', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at}/pensions`, fake);
    await addPot();
    pick('Whose pension', 'Ann');
    set('Provider', 'Acme SIPP');
    expect((screen.getByLabelText('Pension type') as HTMLSelectElement).value).toBe('personal');
    set('Pension type', 'sipp');
    set('Fund value', '250,000');
    expect((screen.getByLabelText('Valued at') as HTMLInputElement).value).toBe('2026-06-01');
    set('Of which crystallised (in drawdown) (optional)', '40000');
    set('Growth a year (optional)', '6');
    set('Annual charge', '0.75');
    set('Tax-free cash rate (optional)', '40');
    set('Protected pension age (optional)', '55');
    save();
    await waitFor(() => expect(fake.db.dcPensions).toHaveLength(1));
    expect(fake.db.dcPensions[0]).toMatchObject({
      personId: ann.id, provider: 'Acme SIPP', pensionType: 'sipp', tfcRate: 0.4, fundValue: 250_000, valueAsAt: '2026-06-01', crystallisedValue: 40_000,
      growthRate: 0.06, annualCharge: 0.0075, protectedPensionAge: 55,
    });
    expect((await screen.findByRole('button', { name: 'Open SIPP, Ann Smith' })).textContent).toContain('Defined contribution · Acme SIPP');
  });

  it('blanks mean none: no crystallised part, the setting’s growth, no charge', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at}/pensions`, fake);
    await addPot();
    pick('Whose pension', 'Ann');
    set('Provider', 'Workplace');
    set('Fund value', '80000');
    save();
    await waitFor(() => expect(fake.db.dcPensions).toHaveLength(1));
    expect(fake.db.dcPensions[0]).toMatchObject({ pensionType: 'personal', crystallisedValue: 0, growthRate: null, annualCharge: null, tfcRate: null, protectedPensionAge: null });
  });

  it('says what’s wrong and saves nothing', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at}/pensions`, fake);
    await addPot();
    pick('Whose pension', 'Ann');
    save();
    await waitFor(() => expect(screen.getByLabelText('Provider').getAttribute('aria-invalid')).toBe('true'));
    expect(screen.getByLabelText('Fund value').getAttribute('aria-invalid')).toBe('true');
    set('Provider', 'Acme SIPP');
    set('Fund value', '100000');
    set('Of which crystallised (in drawdown) (optional)', '100001');
    set('Growth a year (optional)', '25');
    set('Tax-free cash rate (optional)', '120');
    set('Protected pension age (optional)', '65');
    save();
    expect(await within(form()).findByText('The crystallised amount can’t be more than the fund value')).toBeTruthy();
    expect(within(form()).getByText('Growth must be 20% or less')).toBeTruthy();
    expect(within(form()).getByText('The protected tax-free cash can’t be more than 100%')).toBeTruthy();
    expect(within(form()).getByText('The protected pension age must be 60 or less')).toBeTruthy();
    expect(fake.db.dcPensions).toHaveLength(0);
  });

  it('edits and deletes', async () => {
    const pot = makeDcPension(model, ann.id);
    const fake = fakeRepository(data({ dcPensions: [pot] }));
    renderCashFlow(`${at}/pensions`, fake);
    fireEvent.click(await screen.findByRole('button', { name: 'Open Personal pension, Ann Smith' }));
    expect(within(screen.getByRole('group', { name: 'Whose pension' })).getAllByRole('button').map((b) => b.textContent)).toEqual(['Ann']);
    set('Fund value', '210000');
    save('Save changes');
    await waitFor(() => expect(fake.db.dcPensions[0].fundValue).toBe(210_000));
    expect(fake.db.dcPensions[0].id).toBe(pot.id);

    fireEvent.click(await screen.findByRole('button', { name: 'Open Personal pension, Ann Smith' }));
    save('Delete');
    expect((await screen.findByRole('alertdialog')).textContent).toContain('Delete the Acme SIPP pension?');
    fireEvent.click(screen.getByRole('button', { name: 'Delete pension' }));
    await waitFor(() => expect(fake.db.dcPensions).toHaveLength(0));
  });

  it('counts pots in the sidebar', async () => {
    renderCashFlow(at, data({ dcPensions: [makeDcPension(model, ann.id)] }));
    const facts = await screen.findByRole('navigation', { name: 'Facts' });
    expect(within(facts).getByRole('link', { name: /^Pensions/ }).textContent).toBe('Pensions1');
  });
});

describe('in the year drill-down', () => {
  // £200,000 at 6% less 0.75% after growth: 2026/27 growth £12,000, charges £1,590, end £210,410
  const pot = makeDcPension(model, ann.id, { fundValue: 200_000, crystallisedValue: 50_000, growthRate: 0.06, annualCharge: 0.0075 });

  it('shows each pot’s year on the Assets tab, with its parts and when it can be drawn on', async () => {
    renderCashFlow(`${at}/years/2026`, data({ dcPensions: [pot] }));
    fireEvent.click(await screen.findByRole('tab', { name: /Assets & liabilities/ }));
    // FAT-110: the pot's card in "Pensions and allowances", as the DrillAssets board
    const card = within(await screen.findByRole('group', { name: 'Ann’s Acme SIPP' }));
    expect(card.getByText('Personal pension')).toBeTruthy();
    expect(card.getByText('Acme SIPP · flexible drawdown')).toBeTruthy();
    expect(card.getByText('Partly crystallised')).toBeTruthy();
    // 50,000 × 1.06 × 0.9925 = 52,602.50; 150,000 × 1.06 × 0.9925 = 157,807.50
    expect(card.getByText('£52,603')).toBeTruthy();
    expect(card.getByText('£157,808')).toBeTruthy();
    // growth £12,000 less charges £1,590
    expect(card.getByText('Growth this year').nextSibling!.textContent).toBe('+£10,410');
    expect(card.getByText('Minimum pension age').nextSibling!.textContent).toBe('57, reaches it in 2032');
    expect(card.getByText('If Ann died this year').nextSibling!.textContent).toBe('Under 75: tax-free to whoever inherits');
  });

  it('counts pots in the balance sheet apart from the cash reserves, and lists each one on the Assets tab (FAT-190)', async () => {
    renderCashFlow(`${at}/years/2026`, data({ dcPensions: [pot] }));
    const sheet = within(await screen.findByRole('region', { name: 'Balance sheet' }));
    expect(sheet.getByText('Pensions').closest('div')!.textContent).toBe('Pensions£210,410');
    fireEvent.click(screen.getByRole('tab', { name: /Assets & liabilities/ }));
    fireEvent.click(within(screen.getByRole('group', { name: 'View' })).getByRole('button', { name: 'Cards' }));
    const card = within(screen.getByRole('article', { name: 'Ann’s Acme SIPP' }));
    expect(card.getByText('£210,410')).toBeTruthy();
    expect(card.getByText('from £200,000 at the start')).toBeTruthy();
  });

  it('says at a glance how the value is used, with no £0 amount', async () => {
    renderCashFlow(`${at}/years/2026`, data({ dcPensions: [pot] }));
    const glance = await screen.findByText(/is taken as the value on 6 April 2026/);
    expect(glance.textContent).toBe('Ann: DC pension: Acme SIPP. The fund value of £200,000.00 (1 June 2026), £50,000.00 of it crystallised, is taken as the value on 6 April 2026.');
  });

  it('with no pots, the Assets tab lists the cash reserves, and no debts (FAT-190)', async () => {
    renderCashFlow(`${at}/years/2026`, data());
    fireEvent.click(await screen.findByRole('tab', { name: /Assets & liabilities/ }));
    const panel = within(await screen.findByRole('tabpanel', { name: 'Assets & liabilities' }));
    // FAT-110: the pensions panel always shows (allowances, State Pension); other sections only for what they have, no examples
    const pensions = within(panel.getByRole('region', { name: 'Pensions and allowances' }));
    expect(pensions.getByText('Lump sum allowance used')).toBeTruthy();
    expect(pensions.queryByText(/Example/)).toBeNull();
    expect(panel.getByRole('region', { name: 'Cash and savings' })).toBeTruthy();
    expect(panel.queryByRole('region', { name: 'Liabilities' })).toBeNull();
    expect(panel.queryByText(/Example/)).toBeNull();
  });
});
