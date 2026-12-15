import { describe, expect, it } from 'vitest';
import { CashAccountSaveSchema, ScenarioFundingSaveSchema, scenarioFundingFor } from '@calc/core/cashflow';
import { fakeRepository, makeCase, makeCashAccount, makeClient, makeInvestment, makePerson, makeScenario } from './cashflow/fakeRepository';

// FAT-113: a cash account's Keep at least and end date, and a scenario's shortfall funding choices, as the app saves
// and reads them. The database's own rules and copies are in supabase/tests/shortfall_funding.sql.

describe('a cash account’s Keep at least and end date', () => {
  const base = { caseId: crypto.randomUUID(), clientId: crypto.randomUUID(), name: 'Saver', balance: 10_000, valueAsAt: '2026-11-01', owners: [{ personId: crypto.randomUUID(), share: 1 }] };

  it('defaults to nothing kept and no end date', () => {
    expect(CashAccountSaveSchema.parse(base)).toMatchObject({ keepAtLeast: null, endDate: null });
  });

  it('keeps an amount, and a fixed term’s end', () => {
    expect(CashAccountSaveSchema.parse({ ...base, accountType: 'fixed_term', keepAtLeast: 2_000, endDate: '2029-01-01' })).toMatchObject({ keepAtLeast: 2_000, endDate: '2029-01-01' });
  });

  it('refuses a negative amount, and an end date on an account that isn’t a fixed term', () => {
    const errors = (v: object) => { const r = CashAccountSaveSchema.safeParse(v); return r.success ? [] : r.error.issues.map((i) => i.message); };
    expect(errors({ ...base, keepAtLeast: -1 })).toContain('The amount to keep can’t be negative');
    expect(errors({ ...base, endDate: '2029-01-01' })).toContain('Only a fixed term has an end date');
  });
});

describe('a scenario’s funding choices', () => {
  const plan = crypto.randomUUID();

  it('refuses a plan listed twice, or left out and put back', () => {
    const errors = (v: object) => { const r = ScenarioFundingSaveSchema.safeParse(v); return r.success ? [] : r.error.issues.map((i) => i.message); };
    expect(errors({ plans: [{ assetId: plan, excluded: true }, { assetId: plan, putBack: true }] })).toContain('Each plan can only be listed once');
    expect(errors({ plans: [{ assetId: plan, excluded: true, putBack: true }] })).toContain('A plan left out can’t be put back');
    expect(errors({ order: [{ assetId: plan, drawLimit: 'most' }] })).toContain('Choose how much this line takes');
  });

  it('become the engine’s choices for that scenario only', () => {
    const t = '2026-12-01T00:00:00Z';
    const row = { ownerId: plan, caseId: plan, createdAt: t, updatedAt: t };
    const rows = {
      plans: [
        { ...row, scenarioId: 's1', assetId: 'isa', excluded: true, putBack: false, keepAtLeast: null },
        { ...row, scenarioId: 's1', assetId: 'cash', excluded: false, putBack: false, keepAtLeast: 500 },
        { ...row, scenarioId: 's2', assetId: 'lisa', excluded: false, putBack: true, keepAtLeast: null },
      ],
      order: [
        { ...row, scenarioId: 's1', position: 1, assetId: 'gia', drawLimit: 'all' as const },
        { ...row, scenarioId: 's1', position: 0, assetId: 'sipp', drawLimit: 'personalAllowance' as const },
      ],
    };
    expect(scenarioFundingFor(rows, 's1')).toEqual({
      plans: [{ planId: 'isa', excluded: true }, { planId: 'cash', keepAtLeast: 500 }],
      custom: [{ planId: 'sipp', limit: 'personalAllowance' }, { planId: 'gia', limit: 'all' }],
    });
    expect(scenarioFundingFor(rows, 's2')).toEqual({ plans: [{ planId: 'lisa', putBack: true }] });
    expect(scenarioFundingFor(rows, 's3')).toBeUndefined();
  });
});

describe('funding choices in the fake repository', () => {
  const household = makeClient();
  const ann = makePerson(household.id, { firstName: 'Ann', isClient: true });
  const model = makeCase(household.id);
  const base = makeScenario(model.id, { name: 'Base', isBase: true });
  const spend = makeScenario(model.id, { name: 'Spend more', isBase: false });
  const saver = makeCashAccount(model, ann.id, { name: 'Saver' });
  const isa = makeInvestment(model, ann.id, { name: 'ISA', wrapper: 'isa' });
  const own = makeCashAccount(model, ann.id, { name: 'New saver', balance: 0, scenarioId: spend.id });
  const fake = () => fakeRepository({ clients: [household], people: [ann], cases: [model], scenarios: [base, spend], cashAccounts: [saver, own], investments: [isa] });

  it('saves a scenario’s choices, keeping only the ones that change something, and replaces them', async () => {
    const f = fake();
    await f.repo.scenarioFunding.save(spend.id, {
      plans: [{ assetId: isa.id, excluded: true }, { assetId: saver.id }, { assetId: own.id, keepAtLeast: 100 }],
      order: [{ assetId: saver.id }, { assetId: isa.id, drawLimit: 'cgtExempt' }],
    });
    const rows = await f.repo.scenarioFunding.listByCase(model.id);
    expect(rows.plans.map((p) => p.assetId)).toEqual([isa.id, own.id]);
    expect(rows.order.map((o) => [o.position, o.assetId, o.drawLimit])).toEqual([[0, saver.id, 'all'], [1, isa.id, 'cgtExempt']]);
    await f.repo.scenarioFunding.save(spend.id, { plans: [], order: [] });
    expect(await f.repo.scenarioFunding.listByCase(model.id)).toEqual({ plans: [], order: [] });
  });

  it('a new scenario starts with Base’s choices and order, on the case’s own plans', async () => {
    const f = fake();
    await f.repo.scenarioFunding.save(base.id, { plans: [{ assetId: isa.id, excluded: true }], order: [{ assetId: saver.id }, { assetId: isa.id, drawLimit: 'cgtExempt' }] });
    const created = await f.repo.scenarios.create({ caseId: model.id, name: 'From scratch' });
    const rows = await f.repo.scenarioFunding.listByCase(model.id);
    expect(rows.plans.filter((p) => p.scenarioId === created.id).map((p) => p.assetId)).toEqual([isa.id]);
    expect(rows.order.filter((o) => o.scenarioId === created.id).map((o) => [o.position, o.assetId])).toEqual([[0, saver.id], [1, isa.id]]);
  });

  it('a duplicated scenario’s choices go with it, onto its copy of its own plan', async () => {
    const f = fake();
    await f.repo.scenarioFunding.save(spend.id, { plans: [{ assetId: isa.id, excluded: true }, { assetId: own.id, keepAtLeast: 100 }] });
    const copy = await f.repo.scenarios.duplicate(spend.id, { name: 'Spend more 2' });
    const copiedOwn = (await f.repo.cashAccounts.listByCase(model.id)).find((c) => c.scenarioId === copy.id)!;
    const rows = await f.repo.scenarioFunding.listByCase(model.id);
    expect(rows.plans.filter((p) => p.scenarioId === copy.id).map((p) => p.assetId)).toEqual([isa.id, copiedOwn.id]);
  });

  it('a cloned case has every scenario’s choices, on its copies of the plans', async () => {
    const f = fake();
    await f.repo.scenarioFunding.save(spend.id, { plans: [{ assetId: saver.id, keepAtLeast: 0 }], order: [{ assetId: isa.id }] });
    const c2 = await f.repo.cases.clone(model.id, { name: 'Model 2027', valuationDate: '2027-11-15', startTaxYear: 2027 });
    const rows = await f.repo.scenarioFunding.listByCase(c2.id);
    const plans = new Set([...(await f.repo.cashAccounts.listByCase(c2.id)).map((x) => x.id), ...(await f.repo.investments.listByCase(c2.id)).map((x) => x.id)]);
    expect(rows.plans).toHaveLength(1);
    expect(rows.order).toHaveLength(1);
    expect([...rows.plans, ...rows.order].every((x) => plans.has(x.assetId))).toBe(true);
  });
});
