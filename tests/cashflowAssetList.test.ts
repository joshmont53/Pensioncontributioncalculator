import { describe, expect, it } from 'vitest';
import { assetGroups, assetRows, ownerTotals, type AssetRec } from '../src/app/cashflow/assetList';
import { makeBond, makeCase, makeCashAccount, makeClient, makeContribution, makeInvestment, makePerson, makeProperty, makeScenario, makeScenarioEvent } from './cashflow/fakeRepository';

// FAT-188: the Assets page's rows (boards FactAssets and Assets).

const household = makeClient();
const ann = makePerson(household.id, { firstName: 'Ann', lastName: 'Smith', isClient: true });
const bob = makePerson(household.id, { firstName: 'Bob', lastName: 'Smith', isClient: true });
const people = [ann, bob];
const model = makeCase(household.id);
const base = makeScenario(model.id, { name: 'Base', isBase: true });
const joint = [{ personId: ann.id, share: 0.5 }, { personId: bob.id, share: 0.5 }];
const ctx = { people, scenario: base, events: [], contributions: [], incomes: [] };
const one = (rec: AssetRec, c: Partial<Parameters<typeof assetRows>[1]> = {}) => assetRows([rec], { ...ctx, ...c })[0];

describe('asset rows', () => {
  it('names the owner by first name, or Joint', () => {
    expect(one({ kind: 'cash', record: makeCashAccount(model, ann.id) }).owner).toBe('Ann');
    expect(one({ kind: 'cash', record: makeCashAccount(model, ann.id, { owners: joint }) }).owner).toBe('Joint');
  });

  it('describes a cash account', () => {
    expect(one({ kind: 'cash', record: makeCashAccount(model, ann.id, { interestRate: 0.035 }) }).sub).toBe('Easy access · 3.5%');
    expect(one({ kind: 'cash', record: makeCashAccount(model, ann.id) }).sub).toBe('Easy access · cash setting');
    expect(one({ kind: 'cash', record: makeCashAccount(model, ann.id, { isCashIsa: true, interestRate: 0.04 }) }).sub).toBe('Cash ISA · Easy access · 4%');
  });

  it('describes an investment', () => {
    expect(one({ kind: 'inv', record: makeInvestment(model, ann.id, { wrapper: 'isa', baseCost: null }) }).sub).toBe('Risk 4 · Stocks and shares ISA · income reinvested');
    expect(one({ kind: 'inv', record: makeInvestment(model, ann.id, { baseCost: 22_000, incomeTreatment: 'distribute' }) }).sub).toBe('Risk 4 · General account · income paid out · base cost £22,000');
  });

  it('describes a bond: its segments and when it started', () => {
    const b = makeBond(model, ann.id, { premiums: [{ date: '2026-05-01', amount: 60_000, segments: 60 }, { date: '2027-01-01', amount: 40_000, segments: 40 }] });
    expect(one({ kind: 'bond', record: b }).sub).toBe('Onshore · 100 segments · May 2026');
  });

  it('describes a property', () => {
    const home = makeProperty(model, ann.id, { propertyUse: 'main_residence', owners: joint, jointTenancy: true });
    expect(one({ kind: 'prop', record: home }).sub).toBe('Main home · joint tenants · property growth');
    const flat = makeProperty(model, ann.id, { owners: joint, growthRate: 0.03 });
    expect(one({ kind: 'prop', record: flat }).sub).toBe('Buy-to-let · tenants in common · 3% a year');
    expect(one({ kind: 'prop', record: makeProperty(model, ann.id, { growthRate: 0.03 }) }).sub).toBe('Buy-to-let · 3% a year');
  });

  it('tags what happens in the open scenario only', () => {
    const other = makeScenario(model.id, { name: 'Retire early', isBase: false });
    const gia = makeInvestment(model, ann.id);
    const sale = makeScenarioEvent(base, { eventType: 'investment_sale', investmentId: gia.id, triggerKind: 'tax_year', triggerValue: 2030, params: { sell: 'all', amount: null, endTaxYear: null, increase: 'none', increaseRate: null } });
    const elsewhere = makeScenarioEvent(other, { eventType: 'investment_sale', investmentId: gia.id, triggerKind: 'tax_year', triggerValue: 2031, params: { sell: 'all', amount: null, endTaxYear: null, increase: 'none', increaseRate: null } });
    const row = one({ kind: 'inv', record: gia }, { events: [sale, elsewhere] });
    expect(row.tags).toEqual(['Base: Sell everything in 2030/31']);
    expect(row.flow).toBe('Base: Sell everything in 2030/31');
  });

  it('tags a plan new in the scenario, and values it at nothing', () => {
    const isa = makeInvestment(model, ann.id, { wrapper: 'isa', value: 0, scenarioId: base.id });
    const row = one({ kind: 'inv', record: isa });
    expect(row.tags).toEqual(['New in Base']);
    expect(row.value).toBe(0);
  });

  it('puts Lifetime ISA payments first in the money in or out, and a dash when there is none', () => {
    const lisa = makeInvestment(model, ann.id, { wrapper: 'lisa', baseCost: null });
    const pay = makeContribution(model, { personId: ann.id, method: 'lisa', assetId: lisa.id, employeeBasis: 'amount', employeeValue: 4_000, frequency: 'annual' });
    expect(one({ kind: 'inv', record: lisa }, { contributions: [pay] }).flow).toBe('£4,000 a year in (Contributions)');
    expect(one({ kind: 'cash', record: makeCashAccount(model, ann.id) }).flow).toBe('—');
  });
});

describe('asset groups and owners', () => {
  const rows = assetRows([
    { kind: 'cash', record: makeCashAccount(model, ann.id, { balance: 100_000 }) },
    { kind: 'prop', record: makeProperty(model, ann.id, { value: 50_000, owners: joint }) },
    { kind: 'bond', record: makeBond(model, bob.id, { value: 30_000 }) },
  ], ctx);

  it('groups in the board’s order with totals, dropping empty groups', () => {
    expect(assetGroups(rows).map((g) => [g.name, g.total])).toEqual([['Property', 50_000], ['Investments and bonds', 30_000], ['Cash', 100_000]]);
    expect(assetGroups(rows.filter((r) => r.kind === 'cash')).map((g) => g.name)).toEqual(['Cash']);
  });

  it('totals each client’s own plans and share of joint ones, then the joint plans', () => {
    expect(ownerTotals(rows, people)).toEqual([
      { name: 'Ann', value: 125_000 }, { name: 'Bob', value: 55_000 }, { name: 'Joint', value: 50_000 },
    ]);
  });
});
