// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { PensionAllowancesSetSchema } from '@calc/core/cashflow';
import { allowanceSummary } from '../src/app/cashflow/lumpSumAllowance';
import {
  fakeRepository, makeCase, makeClient, makeDbPension, makeDcPension, makePerson, makeProfile, makeScenario, type FakeData,
} from './cashflow/fakeRepository';
import { renderCashFlow } from './cashflow/renderCashFlow';

// FAT-69 and FAT-70: each client's pension allowances (lump sum allowances, MPAA trigger), edited from a row in the Pensions section.

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-07T12:00:00Z'));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const household = makeClient({ name: 'Smith household' });
const ann = makePerson(household.id, { firstName: 'Ann', lastName: 'Smith', isClient: true, dateOfBirth: '1966-04-06', sex: 'female' });
const model = makeCase(household.id, { name: 'Model 2026', startTaxYear: 2026, valuationDate: '2026-06-01' });
const base = makeScenario(model.id);
const pot = makeDcPension(model, ann.id, { fundValue: 200_000 });
const ids = { caseId: model.id, clientId: household.id, personId: ann.id };

const data = (over: Partial<FakeData> = {}): FakeData => ({
  clients: [{ ...household }], people: [{ ...ann }], cases: [{ ...model }], scenarios: [{ ...base }],
  profiles: [makeProfile(model, ann.id, { ageAtDeath: 90 })], dcPensions: [{ ...pot }], ...over,
});
const at = `/cash-flow/cases/${model.id}/scenarios/${base.id}/pensions`;
const set = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const openRow = async () => fireEvent.click(await screen.findByRole('button', { name: 'Edit Pension allowances, Ann Smith' }));
const form = () => within(screen.getByRole('form', { name: 'Pension allowances, Ann Smith' }));

describe('the schema', () => {
  const ok = { ...ids, lsaUsed: 0, lsdbaUsed: 0, pensionProtection: 'none' as const, protectedAmount: null, protectedLsa: null, protectedLsdba: null, mpaaTriggeredOn: null, smallPotsTaken: 0 };
  it('needs the figures each protection uses, and only those', () => {
    expect(PensionAllowancesSetSchema.safeParse(ok).success).toBe(true);
    expect(PensionAllowancesSetSchema.safeParse({ ...ok, pensionProtection: 'fp2016' }).success).toBe(true);
    expect(PensionAllowancesSetSchema.safeParse({ ...ok, pensionProtection: 'fp2016', protectedAmount: 1_000_000 }).success).toBe(false);
    expect(PensionAllowancesSetSchema.safeParse({ ...ok, pensionProtection: 'ip2014' }).success).toBe(false);
    expect(PensionAllowancesSetSchema.safeParse({ ...ok, pensionProtection: 'ip2014', protectedAmount: 1_400_000 }).success).toBe(true);
    expect(PensionAllowancesSetSchema.safeParse({ ...ok, pensionProtection: 'enhanced', protectedLsa: 500_000 }).success).toBe(false);
    expect(PensionAllowancesSetSchema.safeParse({ ...ok, pensionProtection: 'enhanced', protectedLsa: 500_000, protectedLsdba: 400_000 }).success).toBe(false);
    expect(PensionAllowancesSetSchema.safeParse({ ...ok, pensionProtection: 'enhanced', protectedLsa: 500_000, protectedLsdba: 1_600_000 }).success).toBe(true);
    expect(PensionAllowancesSetSchema.safeParse({ ...ok, lsaUsed: -1 }).success).toBe(false);
    // FAT-70: the MPAA began on 6 April 2015
    expect(PensionAllowancesSetSchema.safeParse({ ...ok, mpaaTriggeredOn: '2015-04-06' }).success).toBe(true);
    expect(PensionAllowancesSetSchema.safeParse({ ...ok, mpaaTriggeredOn: '2015-04-05' }).success).toBe(false);
    // FAT-160: 0 to 3 small pots taken before
    expect(PensionAllowancesSetSchema.safeParse({ ...ok, smallPotsTaken: 3 }).success).toBe(true);
    expect(PensionAllowancesSetSchema.safeParse({ ...ok, smallPotsTaken: 4 }).success).toBe(false);
  });
});

describe('summaries', () => {
  it('say the protection and what was used before', () => {
    expect(allowanceSummary(undefined)).toBe('Standard allowances, none used yet');
    const p = makeProfile(model, ann.id);
    expect(allowanceSummary(p)).toBe('Standard allowances, none used yet');
    expect(allowanceSummary({ ...p, pensionProtection: 'fp2016', lsaUsed: 25_000, lsdbaUsed: 100_000 }))
      .toBe('Fixed protection 2016, £25,000 of the LSA and £100,000 of the LSDBA used before');
    expect(allowanceSummary({ ...p, pensionProtection: 'ip2014', protectedAmount: 1_400_000 })).toBe('Individual protection 2014 on £1,400,000, none used yet');
    expect(allowanceSummary({ ...p, pensionProtection: 'enhanced', protectedLsa: 640_000, protectedLsdba: 1_800_000 }))
      .toBe('Enhanced protection: £640,000 and £1,800,000, none used yet');
    expect(allowanceSummary({ ...p, pensionProtection: 'other', protectedLsa: 300_000, protectedLsdba: 1_200_000 }))
      .toBe('Other protection: £300,000 and £1,200,000, none used yet');
    expect(allowanceSummary({ ...p, mpaaTriggeredOn: '2022-05-01' })).toBe('Standard allowances, none used yet · MPAA triggered 1 May 2022');
    expect(allowanceSummary({ ...p, smallPotsTaken: 2 })).toBe('Standard allowances, none used yet · 2 small pots taken');
  });
});

describe('in the Pensions section', () => {
  it('records what was used before and a fixed protection, keeping the age at death', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(at, fake);
    await openRow();
    set('Lump Sum Allowance used (£)', '25,000');
    set('Lump Sum and Death Benefit Allowance used (£)', '100,000');
    set('Protection', 'fp2016');
    expect(screen.queryByLabelText('Protected amount (£)')).toBeNull();
    fireEvent.click(form().getByRole('button', { name: 'Save allowances' }));
    await waitFor(() => expect(fake.repo.profiles.setPensionAllowances).toHaveBeenCalledWith({
      ...ids, lsaUsed: 25_000, lsdbaUsed: 100_000, pensionProtection: 'fp2016', protectedAmount: null, protectedLsa: null, protectedLsdba: null, mpaaTriggeredOn: null, smallPotsTaken: 0,
    }));
    expect(fake.db.profiles[0]).toMatchObject({ ageAtDeath: 90, lsaUsed: 25_000, pensionProtection: 'fp2016' });
    expect(await screen.findByText('Fixed protection 2016, £25,000 of the LSA and £100,000 of the LSDBA used before')).toBeTruthy();
  });

  it('records when the MPAA was triggered before the case (FAT-70)', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(at, fake);
    await openRow();
    set('MPAA triggered on (optional)', '2015-04-05');
    fireEvent.click(form().getByRole('button', { name: 'Save allowances' }));
    expect(await screen.findByText('The MPAA began on 6 April 2015')).toBeTruthy();
    set('MPAA triggered on (optional)', '2022-05-01');
    fireEvent.click(form().getByRole('button', { name: 'Save allowances' }));
    await waitFor(() => expect(fake.db.profiles[0]).toMatchObject({ ageAtDeath: 90, mpaaTriggeredOn: '2022-05-01' }));
    expect(await screen.findByText('Standard allowances, none used yet · MPAA triggered 1 May 2022')).toBeTruthy();
  });

  it('records small pots taken before the case (FAT-160)', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(at, fake);
    await openRow();
    set('Small pots already taken', '1');
    fireEvent.click(form().getByRole('button', { name: 'Save allowances' }));
    await waitFor(() => expect(fake.db.profiles[0]).toMatchObject({ smallPotsTaken: 1 }));
    expect(await screen.findByText('Standard allowances, none used yet · 1 small pot taken')).toBeTruthy();
  });

  it('asks individual protection for the protected amount', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(at, fake);
    await openRow();
    set('Protection', 'ip2014');
    fireEvent.click(form().getByRole('button', { name: 'Save allowances' }));
    expect(await screen.findByText('Enter the protected amount')).toBeTruthy();
    expect(fake.repo.profiles.setPensionAllowances).not.toHaveBeenCalled();
    set('Protected amount (£)', '1,400,000');
    fireEvent.click(form().getByRole('button', { name: 'Save allowances' }));
    await waitFor(() => expect(fake.repo.profiles.setPensionAllowances).toHaveBeenCalledWith(expect.objectContaining({ pensionProtection: 'ip2014', protectedAmount: 1_400_000 })));
  });

  it('takes both allowances from an enhanced protection certificate, and edits them', async () => {
    const fake = fakeRepository(data({
      profiles: [makeProfile(model, ann.id, { ageAtDeath: 90, pensionProtection: 'enhanced', protectedLsa: 640_000, protectedLsdba: 1_800_000 })],
    }));
    renderCashFlow(at, fake);
    expect(await screen.findByText('Enhanced protection: £640,000 and £1,800,000, none used yet')).toBeTruthy();
    await openRow();
    expect((screen.getByLabelText('Lump Sum Allowance (£)') as HTMLInputElement).value).toBe('640000');
    set('Lump Sum and Death Benefit Allowance (£)', '500,000');
    fireEvent.click(form().getByRole('button', { name: 'Save allowances' }));
    expect(await screen.findByText('This can’t be less than the lump sum allowance')).toBeTruthy();
    set('Lump Sum and Death Benefit Allowance (£)', '1,700,000');
    fireEvent.click(form().getByRole('button', { name: 'Save allowances' }));
    await waitFor(() => expect(fake.db.profiles[0]).toMatchObject({ protectedLsa: 640_000, protectedLsdba: 1_700_000 }));
  });

  it('shows for clients with a DC pot or a DB scheme not yet paid, not for State Pension or a scheme being paid only', async () => {
    const paid = makeDbPension(model, ann.id, { inPayment: true });
    renderCashFlow(at, fakeRepository(data({ dcPensions: [], dbPensions: [paid] })));
    expect(await screen.findByRole('listitem', { name: /Ann Smith/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Edit Pension allowances, Ann Smith' })).toBeNull();
    cleanup();
    renderCashFlow(at, fakeRepository(data({ dcPensions: [], dbPensions: [makeDbPension(model, ann.id)] })));
    expect(await screen.findByRole('button', { name: 'Edit Pension allowances, Ann Smith' })).toBeTruthy();
  });
});
