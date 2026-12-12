// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { investmentSummary, lotSummary, subscriptionSummary, ventureTerms } from '../src/app/cashflow/investments';
import { chartRows, scenarioProjection } from '../src/app/cashflow/projection';
import {
  fakeRepository, makeCase, makeClient, makeIncome, makeInvestment, makePerson, makeProfile, makeScenario, makeScenarioEvent, makeSubscriptionLot, type FakeData,
} from './cashflow/fakeRepository';
import { renderCashFlow } from './cashflow/renderCashFlow';
import { card, openAsset, pick, pills, renderAssetForm } from './cashflow/assetPanel';
import { InvestmentForm } from '../src/app/cashflow/components/InvestmentForm';

// FAT-98: VCT, EIS and SEIS on screen: the holding in Assets with its existing subscriptions, new subscriptions in the
// scenario, and the relief, clawback and exemption in the year drill-down.

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-10T12:00:00Z'));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const household = makeClient({ name: 'Smith household' });
const ann = makePerson(household.id, { firstName: 'Ann', lastName: 'Smith', isClient: true, dateOfBirth: '1970-06-15', sex: 'female' });
const model = makeCase(household.id, { name: 'Model 2026', startTaxYear: 2026, valuationDate: '2026-06-01' });
const base = makeScenario(model.id);
const profiles = [makeProfile(model, ann.id, { ageAtDeath: 90 })];
const vct = makeInvestment(model, ann.id, { name: 'Octopus', wrapper: 'vct', value: 0, baseCost: 0, growthRate: 0 });
const eis = makeInvestment(model, ann.id, { name: 'Seedrs', wrapper: 'eis', value: 10_000, baseCost: 0, growthRate: 0.1 });
const data = (over: Partial<FakeData> = {}): FakeData => ({
  clients: [{ ...household }], people: [{ ...ann }], cases: [{ ...model }], scenarios: [{ ...base }], profiles,
  incomes: [makeIncome(model, ann.id, { amount: 60_000 })], ...over,
});
const at = `/cash-flow/cases/${model.id}/scenarios/${base.id}`;
const set = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const subscribe = (investmentId: string, year: number, amount: number, over: Record<string, unknown> = {}) => makeScenarioEvent(base, {
  eventType: 'investment_subscription', investmentId, triggerKind: 'tax_year', triggerValue: year,
  params: { amount, endTaxYear: null, increase: 'none', increaseRate: null, carryBack: false, ...over },
});
const sell = (investmentId: string, year: number) => makeScenarioEvent(base, {
  eventType: 'investment_sale', investmentId, triggerKind: 'tax_year', triggerValue: year, params: { sell: 'all', amount: null, endTaxYear: null, increase: 'none', increaseRate: null },
});
const eisLot = makeSubscriptionLot(model, { assetId: eis.id, subscriptionDate: '2026-04-06', amount: 10_000, reliefRate: 0.3, claimTaxYear: 2026 });

describe('summaries', () => {
  it('say what a holding, its lots and its new subscriptions are', () => {
    expect(investmentSummary(vct, [ann], [])).toBe('£0 (1 June 2026) · no subscriptions recorded · growth 0% a year · no yield · tax-free dividends · Ann Smith');
    expect(investmentSummary(eis, [ann], [eisLot, { ...eisLot, amount: 5_000 }])).toBe('£10,000 (1 June 2026) · 2 subscriptions, £15,000 · growth 10% a year · no yield · dividends taxed · Ann Smith');
    const terms = ventureTerms(2026);
    expect(lotSummary(makeSubscriptionLot(model, { assetId: vct.id, subscriptionDate: '2025-01-15', amount: 10_000, reliefRate: 0.3, claimTaxYear: 2024 }), 'vct', terms))
      .toBe('15 January 2025 · £10,000 · 30% relief, £3,000 claimed 2024/25 · clock ends 15 January 2030');
    expect(lotSummary(makeSubscriptionLot(model, { assetId: eis.id, subscriptionDate: '2025-01-15', amount: 10_000, reliefRate: 0.3, reliefAmount: 2_000, claimTaxYear: 2024 }), 'eis', terms))
      .toBe('15 January 2025 · £10,000 · 30% relief, £2,000 claimed 2024/25 · clock ends 15 January 2028');
    expect(lotSummary(makeSubscriptionLot(model, { assetId: eis.id, subscriptionDate: '2025-01-15', amount: 10_000 }), 'eis', terms)).toBe('15 January 2025 · £10,000 · no relief');
    expect(subscriptionSummary(subscribe(vct.id, 2026, 20_000))).toBe('Subscribe £20,000 in 2026/27');
    expect(subscriptionSummary(subscribe(eis.id, 2027, 10_000, { endTaxYear: 2030, increase: 'fixed', increaseRate: 0.03, carryBack: true })))
      .toBe('Subscribe £10,000 a year, 2027/28 to 2030/31, rising 3% a year · carried back');
  });
});

describe('the chart', () => {
  it('counts a VCT, EIS or SEIS sale’s proceeds once, exempt or not', () => {
    const run = (investments: typeof vct[], subscriptionLots: ReturnType<typeof makeSubscriptionLot>[], events: ReturnType<typeof sell>[]) => chartRows(scenarioProjection({
      caseRecord: model, scenario: base, people: [ann], profiles, incomes: [makeIncome(model, ann.id, { amount: 60_000 })], statePensions: [], dbPensions: [],
      investments, subscriptionLots, events, overrides: [],
    }), [ann], 'nominal');
    const held = { ...vct, value: 10_000 };
    const vctLot = makeSubscriptionLot(model, { assetId: vct.id, subscriptionDate: '2020-01-15', amount: 10_000, reliefRate: 0.3, claimTaxYear: 2019 });
    // an exempt VCT sale
    expect(run([held], [vctLot], [sell(vct.id, 2026)]).find((r) => r.year === 2026)!.sales).toBeCloseTo(10_000, 6);
    // an EIS sale with a chargeable gain
    expect(run([eis], [eisLot], [sell(eis.id, 2027)]).find((r) => r.year === 2027)!.sales).toBeCloseTo(11_000, 6);
  });
});

describe('the Assets section', () => {
  it('adds an EIS holding: no base cost, one owner', async () => {
    const f = renderAssetForm((p) => (
      <InvestmentForm caseId={model.id} clientId={household.id} valuationDate="2026-06-01" people={[ann]} label="Add investment account" venture={ventureTerms(2026, [], model.id)} {...p} />
    ));
    pick('Account type', 'EIS');
    expect(screen.queryByLabelText('Base cost')).toBeNull();
    expect(screen.getByText('30% income tax relief on up to £1,000,000 a year, kept if held 3 years.')).toBeTruthy();
    expect(pills('Owner')).toEqual(['Ann']);
    set('Name', 'Seedrs');
    pick('Owner', 'Ann');
    set('Value', '0');
    f.save();
    await waitFor(() => expect(f.onSave).toHaveBeenCalled());
    expect(f.saved()).toMatchObject({ wrapper: 'eis', owners: [{ personId: ann.id, share: 1 }] });
  });

  it('lists an EIS holding with its type', async () => {
    renderCashFlow(`${at}/assets`, data({ investments: [eis] }));
    expect((await screen.findByRole('button', { name: 'Open Seedrs, Ann' })).textContent).toContain('EIS');
  });

  it('adds an existing subscription, with its holding clock', async () => {
    const fake = fakeRepository(data({ investments: [vct] }));
    renderCashFlow(`${at}/assets`, fake);
    await openAsset('Open Octopus, Ann');
    const lots = card('Subscription lots (VCT, EIS, SEIS)');
    expect(lots.getByText(/None recorded/)).toBeTruthy();
    fireEvent.click(lots.getByRole('button', { name: 'Add subscription' }));
    set('Subscribed on', '2025-01-15');
    set('Amount', '10000');
    set('Relief rate', '30');
    set('Tax year relief claimed', '2024');
    fireEvent.click(within(lots.getByRole('form')).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(fake.db.subscriptionLots).toHaveLength(1));
    expect(fake.db.subscriptionLots[0]).toMatchObject({ assetId: vct.id, subscriptionDate: '2025-01-15', amount: 10_000, reliefRate: 0.3, reliefAmount: null, claimTaxYear: 2024 });
    expect(await screen.findByText('15 January 2025 · £10,000 · 30% relief, £3,000 claimed 2024/25 · clock ends 15 January 2030')).toBeTruthy();
  });

  it('adds a new EIS subscription carried back, on Contributions (FAT-187)', async () => {
    const fake = fakeRepository(data({ investments: [eis] }));
    renderCashFlow(`${at}/contributions`, fake);
    fireEvent.click(await screen.findByRole('button', { name: 'Add contribution' }));
    const panel = within(screen.getByRole('dialog'));
    fireEvent.click(within(panel.getByRole('group', { name: 'What are you adding?' })).getByRole('button', { name: /^VCT, EIS or SEIS/ }));
    for (const s of ['Into', 'How much', 'When', 'In which scenarios']) expect(panel.getByRole('region', { name: s })).toBeTruthy();
    expect(panel.getByText('Saved once for each scenario ticked; change one later without changing the others.')).toBeTruthy();
    fireEvent.click(within(panel.getByRole('group', { name: 'Type' })).getByRole('button', { name: 'EIS' }));
    expect((panel.getByLabelText('Holding') as HTMLSelectElement).value).toBe(eis.id);
    fireEvent.change(panel.getByLabelText('Amount a year'), { target: { value: '10000' } });
    fireEvent.change(panel.getByLabelText('First tax year'), { target: { value: '2027' } });
    fireEvent.click(panel.getByRole('switch', { name: 'Carry back to the previous year (EIS, SEIS)' }));
    expect(panel.getByRole('switch', { name: 'Base' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(panel.getByRole('button', { name: 'Add VCT, EIS or SEIS' }));
    await waitFor(() => expect(fake.db.scenarioEvents).toHaveLength(1));
    expect(fake.db.scenarioEvents[0]).toMatchObject({ scenarioId: base.id, eventType: 'investment_subscription', investmentId: eis.id, triggerValue: 2027, params: { amount: 10_000, carryBack: true } });
    const row = within(await screen.findByRole('button', { name: 'Open Into Seedrs, Ann Smith' }));
    expect(row.getByText('Subscribe £10,000 in 2027/28 · carried back')).toBeTruthy();
    expect(row.getByText('Every scenario')).toBeTruthy();
  });

  it('a VCT has no carry-back', async () => {
    renderCashFlow(`${at}/contributions`, fakeRepository(data({ investments: [vct, eis] })));
    fireEvent.click(await screen.findByRole('button', { name: 'Add contribution' }));
    const panel = within(screen.getByRole('dialog'));
    fireEvent.click(within(panel.getByRole('group', { name: 'What are you adding?' })).getByRole('button', { name: /^VCT, EIS or SEIS/ }));
    fireEvent.click(within(panel.getByRole('group', { name: 'Type' })).getByRole('button', { name: 'VCT' }));
    expect([...(panel.getByLabelText('Holding') as HTMLSelectElement).options].map((o) => o.textContent)).toEqual(['Octopus']);
    expect(panel.queryByRole('switch', { name: /Carry back/ })).toBeNull();
  });

  it('Assets lists what is paid into a holding, with a link to Contributions', async () => {
    renderCashFlow(`${at}/assets`, fakeRepository(data({ investments: [vct], scenarioEvents: [subscribe(vct.id, 2026, 20_000)] })));
    await openAsset('Open Octopus, Ann');
    const paid = card('Paying in, in each scenario');
    expect(paid.getByText('Subscribe £20,000 in 2026/27')).toBeTruthy();
    fireEvent.click(paid.getByRole('button', { name: 'Edit Subscribe £20,000 in 2026/27 on Contributions' }));
    expect(await screen.findByRole('heading', { name: 'Edit: Into Octopus' })).toBeTruthy();
  });

  it('“Add on Contributions” opens a subscription into the holding', async () => {
    renderCashFlow(`${at}/assets`, fakeRepository(data({ investments: [vct, eis] })));
    await openAsset('Open Seedrs, Ann');
    fireEvent.click(card('Paying in, in each scenario').getByRole('button', { name: 'Add on Contributions' }));
    const panel = within(await screen.findByRole('dialog'));
    expect(await panel.findByRole('form', { name: 'Add VCT, EIS or SEIS' })).toBeTruthy();
    expect(within(panel.getByRole('group', { name: 'Type' })).getByRole('button', { name: 'EIS' }).getAttribute('aria-pressed')).toBe('true');
    expect((panel.getByLabelText('Holding') as HTMLSelectElement).value).toBe(eis.id);
  });

  it('a VCT has no transfers out: the card says why', async () => {
    renderCashFlow(`${at}/assets`, data({ investments: [vct] }));
    await openAsset('Open Octopus, Ann');
    expect(card('Transfers in each scenario').getByText(/Nothing can be transferred out of a VCT, EIS or SEIS\./)).toBeTruthy();
  });
});

describe('the year drill-down', () => {
  it('the card shows what was subscribed', async () => {
    renderCashFlow(`${at}/years/2026`, data({ investments: [vct], scenarioEvents: [subscribe(vct.id, 2026, 20_000)] }));
    fireEvent.click(await screen.findByRole('tab', { name: /Assets & liabilities/ }));
    const card = within(await screen.findByRole('region', { name: 'Octopus (VCT)' }));
    expect(card.getByText('Subscribed')).toBeTruthy();
    expect(card.getByText('+£20,000')).toBeTruthy();
  });

  it('the tax card has the relief', async () => {
    renderCashFlow(`${at}/years/2026`, data({ investments: [vct], scenarioEvents: [subscribe(vct.id, 2026, 20_000)] }));
    fireEvent.click(await screen.findByRole('tab', { name: /Income detail/ }));
    const card = within(await screen.findByRole('region', { name: 'Total tax liability' }));
    expect(card.getByText('Venture capital relief')).toBeTruthy();
    expect(card.getByText('VCT relief')).toBeTruthy();
    expect(card.getByText('−£4,000')).toBeTruthy();
  });

  it('an exempt VCT sale is an asset sale row', async () => {
    const lot = makeSubscriptionLot(model, { assetId: vct.id, subscriptionDate: '2020-01-15', amount: 10_000, reliefRate: 0.3, claimTaxYear: 2019 });
    renderCashFlow(`${at}/years/2026`, data({ investments: [{ ...vct, value: 10_000 }], subscriptionLots: [lot], scenarioEvents: [sell(vct.id, 2026)] }));
    fireEvent.click(await screen.findByRole('tab', { name: /Income detail/ }));
    const table = within(await screen.findByRole('table', { name: 'Income sources' }));
    expect(table.getByText('VCT sale')).toBeTruthy();
    expect(table.getByText('Exempt (VCT)')).toBeTruthy();
    expect(table.getByText('Exempt: no capital gains tax on a VCT; no relief withdrawn')).toBeTruthy();
  });

  it('an early sale: relief withdrawn, the gain chargeable', async () => {
    const d = data({ investments: [eis], subscriptionLots: [eisLot], scenarioEvents: [sell(eis.id, 2027)] });
    renderCashFlow(`${at}/years/2027`, d);
    fireEvent.click(await screen.findByRole('tab', { name: /Assets & liabilities/ }));
    const card = within(await screen.findByRole('region', { name: 'Seedrs (EIS)' }));
    expect(card.getByText('start of year; relief withdrawn £3,000; chargeable gain £1,000')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: /Income detail/ }));
    const tax = within(await screen.findByRole('region', { name: 'Total tax liability' }));
    expect(tax.getByText('Relief withdrawn')).toBeTruthy();
  });
});
