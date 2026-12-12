// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { project, type Contribution, type IncomeWithDetails } from '@calc/core/cashflow';
import { incomeSourceRows, taxBandPicture } from '../src/app/cashflow/drilldown';
import { TaxBandChart } from '../src/app/cashflow/components/TaxBandChart';
import {
  fakeRepository, makeCase, makeClient, makeContribution, makeDcPension, makeIncome, makePerson, makeProfile, makeScenario,
} from './cashflow/fakeRepository';
import { renderCashFlow } from './cashflow/renderCashFlow';
import { openWorking } from './cashflow/drillDown';

// FAT-84: the relief display. The band chart's relief zones and the tax card's
// relief sections must be the engine's figures. 2026/27 rUK: allowance £12,570,
// basic rate band £37,700, taper from £100,000; Class 1 NI 8% to £50,270, then 2%.

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
});
afterEach(cleanup);

const household = makeClient({ name: 'Smith household' });
const ann = makePerson(household.id, { firstName: 'Ann', lastName: 'Smith', isClient: true, sex: 'female', dateOfBirth: '1980-06-15' });
const model = makeCase(household.id, { name: 'Model 2026', valuationDate: '2026-06-01', startTaxYear: 2026 });
const base = makeScenario(model.id, { name: 'Base' });
const profile = makeProfile(model, ann.id, { ageAtDeath: 90 });
const pot = makeDcPension(model, ann.id, { provider: 'Acme SIPP', fundValue: 50_000, growthRate: 0 });

const salary = (amount: number) => makeIncome(model, ann.id, { incomeType: 'employment', description: 'NHS', amount, frequency: 'annual', escalationType: 'none', employment: { bonusAmount: 0 } });
const ras = (net: number) => makeContribution(model, { personId: ann.id, assetId: pot.id, method: 'relief_at_source', employeeBasis: 'amount', employeeValue: net, employeeAmountIsNet: true });
const giftAid = (paid: number) => makeContribution(model, { personId: ann.id, method: 'gift_aid', charityName: 'Oxfam', employeeBasis: 'amount', employeeValue: paid, employeeAmountIsNet: true });
const workplace = (job: IncomeWithDetails, method: 'salary_sacrifice' | 'net_pay', share: number) =>
  makeContribution(model, { personId: ann.id, assetId: pot.id, employmentIncomeId: job.id, method, employeeBasis: 'percent', employeeValue: share });

function picture(incomes: IncomeWithDetails[], contributions: Contribution[]) {
  const p = project({ caseRecord: model, people: [ann], profiles: [profile], incomes, dcPensions: [pot], contributions }, { id: base.id, caseId: model.id }, { overrides: [] });
  const y = p.years[0];
  const rows = incomeSourceRows(y, incomes);
  return { y, rows, pic: taxBandPicture(y, rows, ann.id)! };
}
const zones = (pic: ReturnType<typeof picture>['pic']) => pic.zones.map((z) => [z.kind, z.from, z.to]);

describe('the band chart’s relief zones', () => {
  // £110,000 with £10,000 gross relief at source: the basic rate band runs to 12,570 + 47,700 = 60,270; the extra
  // £10,000 of it (50,270 to 60,270) is the extension. The additional rate edge (12,570 + 135,140) is past the income.
  it('relief at source: the extended part of the basic rate band, and adjusted net income £100,000', () => {
    const { pic } = picture([salary(110_000)], [ras(8_000)]);
    expect(zones(pic)).toEqual([['nil', 0, 12_570], ['basic', 12_570, 60_270], ['higher', 60_270, 110_000]]);
    expect(pic.extensions).toEqual([{ kind: 'reliefAtSource', edge: 'basic', from: 50_270, to: 60_270 }]);
    expect(pic.adjustedNetIncome).toEqual({ at: 100_000, reliefAtSource: 10_000, giftAid: 0 });
  });

  it('relief at source then Gift Aid: £5,000 gross each, side by side', () => {
    const { pic } = picture([salary(110_000)], [ras(4_000), giftAid(4_000)]);
    expect(pic.extensions).toEqual([
      { kind: 'reliefAtSource', edge: 'basic', from: 50_270, to: 55_270 },
      { kind: 'giftAid', edge: 'basic', from: 55_270, to: 60_270 },
    ]);
  });

  it('only as far as the income reaches: £52,000 with £10,000 gross shows £1,730 of extension', () => {
    const { pic } = picture([salary(52_000)], [ras(8_000)]);
    expect(pic.extensions).toEqual([{ kind: 'reliefAtSource', edge: 'basic', from: 50_270, to: 52_000 }]);
  });

  it('additional rate: the extended part of the higher rate band too', () => {
    // £160,000, £16,000 net = £20,000 gross: allowance nil; basic to 57,700, higher to 145,140; the usual edges 37,700 and 125,140
    const { pic } = picture([salary(160_000)], [ras(16_000)]);
    expect(pic.extensions).toEqual([
      { kind: 'reliefAtSource', edge: 'basic', from: 37_700, to: 57_700 },
      { kind: 'reliefAtSource', edge: 'higher', from: 125_140, to: 145_140 },
    ]);
  });

  it('net pay: hatched after taxable income, as pay that isn’t taxed', () => {
    const job = salary(60_000);
    const { pic } = picture([job], [workplace(job, 'net_pay', 0.05)]);
    expect(pic.gross).toBe(60_000);
    expect(pic.taxedTo).toBe(57_000);
    expect(zones(pic)).toEqual([['nil', 0, 12_570], ['basic', 12_570, 50_270], ['higher', 50_270, 57_000], ['netPay', 57_000, 60_000]]);
    expect(pic.extensions).toEqual([]);
    expect(pic.adjustedNetIncome).toBeNull();
  });

  it('salary sacrifice: the pay given up sits past the total', () => {
    const job = salary(60_000);
    const { pic } = picture([job], [workplace(job, 'salary_sacrifice', 0.05)]);
    expect(pic.gross).toBe(57_000);
    expect(zones(pic)).toEqual([['nil', 0, 12_570], ['basic', 12_570, 50_270], ['higher', 50_270, 57_000], ['salarySacrifice', 57_000, 60_000]]);
    expect(pic.end).toBe(60_000);
  });

  it('draws them, with the legend and the adjusted net income arrow', () => {
    const job = salary(110_000);
    const { y, rows } = picture([job], [ras(4_000), giftAid(4_000), workplace(job, 'salary_sacrifice', 0.02)]);
    const { container } = render(<TaxBandChart year={y} rows={rows} clients={[ann]} k={1} avatar={() => null} />);
    expect(container.querySelectorAll('[data-extension="reliefAtSource"]')).toHaveLength(1);
    expect(container.querySelectorAll('[data-extension="giftAid"]')).toHaveLength(1);
    expect(container.querySelector('[data-zone="salarySacrifice"]')).toBeTruthy();
    expect(screen.getByText('Pension relief (band extension)')).toBeTruthy();
    expect(screen.getByText('Gift Aid relief (band extension)')).toBeTruthy();
    expect(screen.getByText('Pension contributions from pay (salary sacrifice, net pay)')).toBeTruthy();
    // £110,000 less £2,200 sacrificed = £107,800; less £10,000 gross = £97,800
    expect(screen.getByText('£97,800 adjusted net income')).toBeTruthy();
    expect(screen.getByText('£5,000 pension + £5,000 Gift Aid (gross)')).toBeTruthy();
    fireEvent.mouseMove(container.querySelector('[data-extension="reliefAtSource"]')!);
    expect(screen.getByRole('tooltip').textContent).toContain('£5,000 of income taxed at 20%, not 40%');
  });
});

describe('the tax card’s relief sections', () => {
  const at = `/cash-flow/cases/${model.id}/scenarios/${base.id}/years/2026`;
  const open = async (contributions: Contribution[], incomes: IncomeWithDetails[]) => {
    renderCashFlow(at, fakeRepository({
      clients: [{ ...household }], people: [{ ...ann }], cases: [{ ...model }], scenarios: [{ ...base }], profiles: [profile], dcPensions: [{ ...pot }], incomes, contributions,
    }));
    fireEvent.click(await screen.findByRole('tab', { name: /Income detail/ }));
    openWorking(screen.getByRole('region', { name: 'Total tax liability' }));
    openWorking(screen.getByRole('region', { name: 'Tax relief on contributions' }));
    return within(screen.getByRole('tabpanel', { name: 'Income detail' }));
  };
  const row = (panel: ReturnType<typeof within>, label: string) => panel.getByText(label).closest('div')!.textContent;

  it('relief at source on £110,000: £2,000 from the provider, £4,000 through self-assessment', async () => {
    const panel = await open([ras(8_000)], [salary(110_000)]);
    expect(panel.getByText('Pension relief (relief at source)')).toBeTruthy();
    expect(row(panel, 'Paid by the client (net)')).toContain('£8,000');
    expect(row(panel, 'Basic rate tax added by the provider')).toContain('+£2,000');
    expect(row(panel, 'Gross contribution')).toContain('£10,000');
    expect(row(panel, 'Extra relief through self-assessment')).toContain('−£4,000');
    // the relief card: £2,000 + £4,000 = £6,000, 60% of the £10,000 gross
    expect(row(panel, 'Ann’s effective relief')).toContain('£6,000 (60%)');
  });

  it('Gift Aid on £110,000: the charity’s £2,000 and £4,000 through self-assessment', async () => {
    const panel = await open([giftAid(8_000)], [salary(110_000)]);
    expect(row(panel, 'Donations paid')).toContain('£8,000');
    expect(row(panel, 'Basic rate tax claimed by the charity')).toContain('+£2,000');
    expect(row(panel, 'Gross Gift Aid')).toContain('£10,000');
    expect(row(panel, 'Extra relief through self-assessment')).toContain('−£4,000');
  });

  it('salary sacrifice of £3,000 on £60,000: £1,200 of income tax and £60 of NI saved', async () => {
    const job = salary(60_000);
    const panel = await open([workplace(job, 'salary_sacrifice', 0.05)], [job]);
    expect(row(panel, 'Salary given up')).toContain('£3,000');
    expect(row(panel, 'Income tax saved')).toContain('−£1,200');
    expect(row(panel, 'NI saved')).toContain('−£60');
  });
});
