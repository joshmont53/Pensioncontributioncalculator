// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { aboveAttitude, attitudeFor, dcPensionAssetId, project, riskLevelText, riskReturnKey, type Projection } from '@calc/core/cashflow';
import { aboveAttitudeNote, attitudeLine, riskPlaceholder, riskTerms } from '../src/app/cashflow/riskLevels';
import { assetRows, riskSpread } from '../src/app/cashflow/assetList';
import { PRODUCTS, previewFor, previewTerms } from '../src/app/cashflow/addAsset';
import { InvestmentForm } from '../src/app/cashflow/components/InvestmentForm';
import { DcPensionForm } from '../src/app/cashflow/components/DcPensionForm';
import {
  fakeRepository, makeCase, makeCashAccount, makeClient, makeDcPension, makeInvestment, makeOverride, makePerson, makeProfile, makeScenario, type FakeData,
} from './cashflow/fakeRepository';
import { renderCashFlow } from './cashflow/renderCashFlow';
import { pick, pills, pressed, renderAssetForm, set } from './cashflow/assetPanel';

// FAT-171: each investment and DC pension has a risk level 1 to 7. Unless it has its own rate it grows at its level's
// rate (Settings › Risk levels, 2% to 8%, per-year overrides); each client's attitude to risk is on People, and plans
// above it are flagged.

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-09T12:00:00Z'));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const household = makeClient({ name: 'Smith household' });
const ann = makePerson(household.id, { firstName: 'Ann', lastName: 'Smith', isClient: true, dateOfBirth: '1975-06-15', sex: 'female' });
const bob = makePerson(household.id, { firstName: 'Bob', lastName: 'Smith', isClient: true, dateOfBirth: '1973-02-01', sex: 'male' });
const model = makeCase(household.id, { name: 'Model 2026', startTaxYear: 2026, valuationDate: '2026-06-01' });
const base = makeScenario(model.id);
const profiles = [makeProfile(model, ann.id, { ageAtDeath: 90, attitudeToRisk: 4 }), makeProfile(model, bob.id, { ageAtDeath: 90, attitudeToRisk: 6 })];
const data = (over: Partial<FakeData> = {}): FakeData => ({
  clients: [{ ...household }], people: [{ ...ann }, { ...bob }], cases: [{ ...model }], scenarios: [{ ...base }], profiles, ...over,
});
const at = `/cash-flow/cases/${model.id}/scenarios/${base.id}`;
const run = (over: Parameters<typeof project>[0] extends infer F ? Partial<F> : never, overrides = [] as ReturnType<typeof makeOverride>[]): Projection =>
  project({ caseRecord: model, people: [ann, bob], profiles, incomes: [], ...over }, { id: base.id, caseId: model.id, isBase: true, events: [] }, { overrides });

describe('the scale', () => {
  it('names each level, and a missing level is Balanced', () => {
    expect(riskLevelText(1)).toBe('1, Very cautious');
    expect(riskLevelText(4)).toBe('4, Balanced');
    expect(riskLevelText(7)).toBe('7, Very adventurous');
    expect(riskReturnKey(6)).toBe('economic.riskReturn6');
    expect(riskReturnKey(null)).toBe('economic.riskReturn4');
    expect(riskReturnKey(9)).toBe('economic.riskReturn4');
  });

  it('checks a plan against its owner, a joint plan against the more cautious owner', () => {
    const attitudes = new Map([[ann.id, 4], [bob.id, 6]]);
    expect(attitudeFor([bob.id], attitudes)).toBe(6);
    expect(attitudeFor([ann.id, bob.id], attitudes)).toBe(4);
    expect(attitudeFor(['someone else'], attitudes)).toBeNull();
    expect(aboveAttitude(5, 4)).toBe(true);
    expect(aboveAttitude(4, 4)).toBe(false);
    expect(aboveAttitude(7, null)).toBe(false);
  });
});

describe('growth', () => {
  it('an investment with no rate grows at its level’s setting; its own rate wins', () => {
    const six = makeInvestment(model, ann.id, { name: 'Adventurous', riskLevel: 6, growthRate: null, annualCharge: null, yieldRate: 0 });
    const own = makeInvestment(model, ann.id, { name: 'Own rate', riskLevel: 6, growthRate: 0.03, annualCharge: null, yieldRate: 0 });
    const p = run({ investments: [six, own] });
    const y = p.years[0];
    const growth = (id: string) => y.assets.find((a) => a.investment?.investmentId === id)!;
    expect(growth(six.id).growth).toBeCloseTo(six.value * 0.07, 6);
    expect(growth(six.id).investment).toMatchObject({ riskLevel: 6, rateSource: 'setting' });
    expect(growth(own.id).growth).toBeCloseTo(own.value * 0.03, 6);
    const line = y.lines.find((l) => l.id === `2026:asset:${growth(six.id).assetId}:growth`)!;
    expect(line.explanation).toMatch(/^7% \(the risk 6 setting\)/);
  });

  it('a DC pension grows at its level’s setting, with the setting’s per-year overrides', () => {
    const pot = makeDcPension(model, ann.id, { id: 'dc1', riskLevel: 2, growthRate: null, annualCharge: 0 });
    const later = makeOverride({ key: 'economic.riskReturn2', value: 0.01, fromTaxYear: 2028 });
    const p = run({ dcPensions: [pot] }, [later]);
    const asset = (year: number) => p.years.find((y) => y.year === year)!.assets.find((a) => a.assetId === dcPensionAssetId('dc1'))!;
    expect(asset(2026).growth / asset(2026).opening).toBeCloseTo(0.03, 9);
    expect(asset(2026).dcPension?.riskLevel).toBe(2);
    expect(asset(2028).growth / asset(2028).opening).toBeCloseTo(0.01, 9);
  });
});

describe('helpers', () => {
  const terms = riskTerms(2026, [], model.id, base.id, profiles);
  it('read each level’s rate and each client’s attitude', () => {
    expect(terms.rates).toEqual({ 1: 0.02, 2: 0.03, 3: 0.04, 4: 0.05, 5: 0.06, 6: 0.07, 7: 0.08 });
    expect(terms.attitudes.get(ann.id)).toBe(4);
    expect(riskPlaceholder(4, terms, true)).toBe('From risk level 4: 5%');
    expect(riskPlaceholder(4, terms, false)).toBe('From risk level 4');
  });

  it('say when a plan is above the attitude, naming whose', () => {
    expect(aboveAttitudeNote(5, [ann.id], terms, [ann, bob])).toBe('Risk 5 is above Ann’s attitude to risk (4, Balanced): the plan will be flagged on Assets.');
    expect(aboveAttitudeNote(5, [bob.id], terms, [ann, bob])).toBeNull();
    expect(aboveAttitudeNote(5, [ann.id, bob.id], terms, [ann, bob])).toMatch(/^Risk 5 is above Ann’s/);
    expect(attitudeLine([ann, bob], terms.attitudes)).toBe('Ann’s attitude to risk: 4, Balanced. Bob’s: 6, Adventurous. Plans above it are flagged.');
    expect(attitudeLine([ann], new Map())).toBe('No attitude to risk recorded yet: add each client’s on People, and plans above it are flagged.');
  });

  it('the Assets rows: the risk column, the flag, and the spread by level', () => {
    const isa = makeInvestment(model, ann.id, { name: 'ISA', wrapper: 'isa', baseCost: null, riskLevel: 5, value: 30_000 });
    const cash = makeCashAccount(model, ann.id, { name: 'Savings', balance: 25_000 });
    const rows = assetRows([{ kind: 'inv', record: isa }, { kind: 'cash', record: cash }], { people: [ann, bob], scenario: base, events: [], contributions: [], incomes: [], attitudes: terms.attitudes });
    expect(rows.map((r) => [r.risk, r.above])).toEqual([['Risk 5', 'Above Ann’s attitude to risk (4, Balanced)'], ['Risk 1', null]]);
    expect(rows[0].tags).toContain('Above Ann’s attitude to risk (4, Balanced)');
    const pot = makeDcPension(model, bob.id, { riskLevel: 5, fundValue: 100_000 });
    expect(riskSpread(rows, [pot]).map((s) => s.value)).toEqual([25_000, 0, 0, 0, 130_000, 0, 0]);
  });

  it('the Add asset preview grows a blank rate at the level', () => {
    const t = previewTerms(2026, [], model.id, base.id, '5%');
    const p = previewFor({ label: 'Stocks and shares ISA' }, 'inv', { wrapper: 'isa', name: 'ISA', value: 10_000, riskLevel: 7, growthRate: null, annualCharge: 0.01, owners: [{ personId: ann.id, share: 1 }] }, [ann, bob], t, { count: 0, total: 0 });
    expect(p.tags[0]).toBe('Risk 7');
    expect(p.note).toBe('Illustrative: 7% a year after charges (risk 7), before payments in, sales and transfers.');
  });
});

describe('the forms', () => {
  const terms = riskTerms(2026, [], model.id, base.id, profiles);
  const asset = { caseId: model.id, clientId: household.id, valuationDate: '2026-06-01', people: [ann, bob], label: 'Add investment account', risk: terms };

  it('an investment: the level, its placeholder, and the note above the attitude', async () => {
    const f = renderAssetForm((p) => <InvestmentForm {...asset} {...p} />);
    expect(pills('Risk level')).toEqual(['1', '2', '3', '4', '5', '6', '7']);
    expect(pressed('Risk level')).toBe('4');
    set('Name', 'Shares');
    pick('Owner', 'Ann');
    set('Value', '10000');
    set('Base cost', '8000');
    expect(screen.queryByText(/is above Ann’s attitude to risk/)).toBeNull();
    pick('Risk level', '6');
    expect((screen.getByLabelText(/^Growth a year/) as HTMLInputElement).placeholder).toBe('From risk level 6: 7%');
    expect(screen.getByText('6, Adventurous: grows 7% a year before charges (Settings and assumptions › Risk levels). A growth rate below overrides it.')).toBeTruthy();
    expect(screen.getByText('Risk 6 is above Ann’s attitude to risk (4, Balanced): the plan will be flagged on Assets.')).toBeTruthy();
    f.save();
    await waitFor(() => expect(f.onSave).toHaveBeenCalled());
    expect(f.saved()).toMatchObject({ riskLevel: 6, growthRate: null });
  });

  it('a stocks and shares ISA added from Add asset starts at 5; a VCT, EIS or SEIS at 7 (board AddAsset)', () => {
    const level = (id: string) => (PRODUCTS.find((x) => x.id === id)!.preset as { riskLevel?: string }).riskLevel;
    expect(['ssisa', 'lisa', 'gia', 'vct', 'eis', 'seis'].map(level)).toEqual(['5', undefined, undefined, '7', '7', '7']);
    renderAssetForm((p) => <InvestmentForm {...asset} {...p} preset={{ wrapper: 'isa', riskLevel: '5' }} />);
    expect(pressed('Risk level')).toBe('5');
  });

  it('a DC pension: the level and its rate in the placeholder', async () => {
    const f = renderAssetForm((p) => <DcPensionForm caseId={model.id} clientId={household.id} valuationDate="2026-06-01" people={[ann]} label="Add defined contribution pension" risk={terms} {...p} />);
    expect(pressed('Risk level')).toBe('4');
    expect((screen.getByLabelText(/^Growth a year/) as HTMLInputElement).placeholder).toBe('From risk level 4: 5%');
    expect(screen.getByText(/^4, Balanced: grows 5% a year before charges/)).toBeTruthy();
    pick('Risk level', '2');
    expect((screen.getByLabelText(/^Growth a year/) as HTMLInputElement).placeholder).toBe('From risk level 2: 3%');
    set(/^Growth a year/, '4');
    expect(screen.getByText('2, Cautious would grow 3% a year; this plan uses its own growth rate below.')).toBeTruthy();
    set(/^Growth a year/, '');
    set('Provider', 'Aviva');
    set('Fund value', '100000');
    set('Annual charge', '0.5');
    f.save();
    await waitFor(() => expect(f.onSave).toHaveBeenCalled());
    expect(f.saved()).toMatchObject({ riskLevel: 2 });
  });
});

describe('the pages', () => {
  it('People: each client’s attitude to risk, saved for the case', async () => {
    const fake = fakeRepository(data({ profiles: [makeProfile(model, ann.id, { ageAtDeath: 90 }), makeProfile(model, bob.id, { ageAtDeath: 90 })] }));
    renderCashFlow(`${at}/people`, fake);
    fireEvent.click(await screen.findByRole('button', { name: 'Open Ann Smith' }));
    const section = within(screen.getByRole('region', { name: 'Attitude to risk in this case' }));
    expect(within(section.getByRole('group', { name: 'Attitude to risk' })).getAllByRole('button').map((b) => b.textContent))
      .toEqual(['1, Very cautious', '2, Cautious', '3, Moderately cautious', '4, Balanced', '5, Moderately adventurous', '6, Adventurous', '7, Very adventurous', 'Not recorded']);
    fireEvent.click(section.getByRole('button', { name: '3, Moderately cautious' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(fake.db.profiles.find((p) => p.personId === ann.id)).toMatchObject({ attitudeToRisk: 3, ageAtDeath: 90 }));
    expect(await within(await screen.findByRole('button', { name: 'Open Ann Smith' })).findByText('Attitude to risk 3, Moderately cautious')).toBeTruthy();
  });

  it('Assets: the risk tag and flag, the Risk level column, and the spread by level', async () => {
    const isa = makeInvestment(model, ann.id, { name: 'Ann’s ISA', wrapper: 'isa', baseCost: null, riskLevel: 5, value: 30_000 });
    const pot = makeDcPension(model, ann.id, { riskLevel: 4, fundValue: 150_000 });
    renderCashFlow(`${at}/assets`, data({ investments: [isa], dcPensions: [pot] }));
    const row = await screen.findByRole('button', { name: 'Open Ann’s ISA, Ann' });
    expect(within(row).getByText(/^Risk 5 · /)).toBeTruthy();
    expect(within(row).getByText('Above Ann’s attitude to risk (4, Balanced)')).toBeTruthy();

    fireEvent.click(within(screen.getByRole('group', { name: 'View' })).getByRole('button', { name: 'Table' }));
    const table = within(screen.getByRole('table', { name: 'Assets' }));
    expect(table.getByText('Risk 5')).toBeTruthy();

    fireEvent.click(within(screen.getByRole('group', { name: 'View' })).getByRole('button', { name: 'Visual' }));
    const spread = within(screen.getByRole('region', { name: 'Risk spread' }));
    expect(spread.getByRole('heading', { name: 'Investments and pensions by risk level' })).toBeTruthy();
    expect(spread.getByLabelText('Risk 4: £150,000')).toBeTruthy();
    expect(spread.getByLabelText('Risk 5: £30,000')).toBeTruthy();
    expect(spread.getByText('Ann’s attitude to risk: 4, Balanced. Bob’s: 6, Adventurous. Plans above it are flagged.')).toBeTruthy();
  });

  it('the year drill-down: a Risk column', async () => {
    const isa = makeInvestment(model, ann.id, { name: 'Ann’s ISA', wrapper: 'isa', baseCost: null, riskLevel: 5 });
    renderCashFlow(`${at}/years/2026`, data({ investments: [isa] }));
    fireEvent.click(await screen.findByRole('tab', { name: /Assets & liabilities/ }));
    fireEvent.click(within(screen.getAllByRole('group', { name: 'View' }).at(-1)!).getByRole('button', { name: 'Table' }));
    const table = within(await screen.findByRole('table', { name: 'Asset breakdown' }));
    expect(table.getAllByRole('columnheader').map((h) => h.textContent).slice(0, 3)).toEqual(['Asset', 'Owner', 'Risk']);
    const isaRow = table.getByText('Ann’s ISA').closest('tr')!;
    expect(within(isaRow).getByText('5')).toBeTruthy();
  });
});
