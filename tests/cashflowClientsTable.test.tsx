// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { formatDay } from '../src/app/format';
import { clientRows, currentCase, peopleText, sortRows } from '../src/app/cashflow/clientsTable';
import { makeCase, makeClient, makePerson, makeScenario } from './cashflow/fakeRepository';
import { currentPath, renderCashFlow } from './cashflow/renderCashFlow';

// FAT-152: the Clients table.

afterEach(cleanup);

const TODAY = '2026-12-06';

describe('current case', () => {
  const k = (over: Parameters<typeof makeCase>[1]) => makeCase('c', over);
  it('prefers an active case, then the latest valuation, then the newest', () => {
    const oldActive = k({ name: 'A', status: 'active', valuationDate: '2025-01-01' });
    const newDraft = k({ name: 'B', status: 'draft', valuationDate: '2026-12-01' });
    expect(currentCase([newDraft, oldActive])?.name).toBe('A');
    const d1 = k({ name: 'C', status: 'draft', valuationDate: '2026-01-01' });
    const d2 = k({ name: 'D', status: 'draft', valuationDate: '2026-06-01' });
    expect(currentCase([d1, d2])?.name).toBe('D');
    const same1 = k({ name: 'E', valuationDate: '2026-06-01' });
    const same2 = k({ name: 'F', valuationDate: '2026-06-01' });
    expect(currentCase([same1, same2])?.name).toBe('F');
  });
  it('ignores archived cases; none → null', () => {
    expect(currentCase([k({ archivedAt: '2026-11-01T00:00:00Z' }), k({ status: 'archived' })])).toBeNull();
    expect(currentCase([])).toBeNull();
  });
});

describe('people', () => {
  it('lists living clients with their age today, leaving out children, archived and deceased people', () => {
    const people = [
      makePerson('h', { firstName: 'Ann', isClient: true, dateOfBirth: '1981-03-14' }),
      makePerson('h', { firstName: 'Bob', isClient: true, dateOfBirth: '1978-12-07' }), // 48 tomorrow
      makePerson('h', { firstName: 'Cat', isClient: false, dateOfBirth: '2010-01-01' }),
      makePerson('h', { firstName: 'Dan', isClient: true }),
      makePerson('h', { firstName: 'Eve', isClient: true, dateOfDeath: '2020-01-01' }),
      makePerson('h', { firstName: 'Fay', isClient: true, archivedAt: '2026-01-01T00:00:00Z' }),
    ];
    expect(peopleText(people, TODAY)).toBe('Ann 45, Bob 47, Dan');
  });
});

describe('last opened', () => {
  const now = new Date('2026-12-06T10:00:00Z');
  it.each([
    [null, 'Never'],
    ['2026-12-06T08:00:00Z', 'Today'],
    ['2026-12-05T23:30:00Z', 'Yesterday'],
    ['2026-11-28T09:00:00Z', '28 Nov 2026'],
  ])('%s → %s', (v, out) => expect(formatDay(v, now)).toBe(out));
  it('uses UK time: 11:30pm on 31 May UTC is 1 June in London', () => {
    expect(formatDay('2026-05-31T23:30:00Z', new Date('2026-06-01T09:00:00Z'))).toBe('Today');
  });
});

describe('sorting', () => {
  const [a, b, c] = ['Adams', 'brown', 'Carter'].map((name) => makeClient({ name }));
  const caseB = makeCase(b.id, { name: 'Alpha' });
  const caseC = makeCase(c.id, { name: 'Zulu' });
  const rows = clientRows({
    clients: [c, a, b], people: [], cases: [caseB, caseC], scenarios: [],
    opens: [{ clientId: a.id, ownerId: a.ownerId, lastOpenedAt: '2026-12-01T00:00:00Z' }, { clientId: c.id, ownerId: c.ownerId, lastOpenedAt: '2026-12-05T00:00:00Z' }],
  }, TODAY);
  const names = (key: Parameters<typeof sortRows>[1], dir: Parameters<typeof sortRows>[2]) => sortRows(rows, key, dir).map((r) => r.client.name);
  it('by household, ignoring case', () => {
    expect(names('household', 'asc')).toEqual(['Adams', 'brown', 'Carter']);
    expect(names('household', 'desc')).toEqual(['Carter', 'brown', 'Adams']);
  });
  it('by current case or last opened, with the blanks always last', () => {
    expect(names('case', 'asc')).toEqual(['brown', 'Carter', 'Adams']);
    expect(names('case', 'desc')).toEqual(['Carter', 'brown', 'Adams']);
    expect(names('lastOpened', 'desc')).toEqual(['Carter', 'Adams', 'brown']);
    expect(names('lastOpened', 'asc')).toEqual(['Adams', 'Carter', 'brown']);
  });
});

describe('the page', () => {
  const smith = makeClient({ name: 'Smith household', adviserReference: 'SMI-001' });
  const jones = makeClient({ name: 'Jones household', adviserReference: 'JON-001' });
  const ann = makePerson(smith.id, { firstName: 'Ann', isClient: true, dateOfBirth: '1981-03-14' });
  const model = makeCase(smith.id, { name: 'Model 2026', status: 'active' });
  const base = makeScenario(model.id, { name: 'Base' });
  const early = makeScenario(model.id, { name: 'Retire at 60', isBase: false, sortOrder: 1 });
  const data = () => ({
    clients: [smith, jones], people: [ann], cases: [model], scenarios: [base, early],
    clientOpens: [{ clientId: smith.id, ownerId: smith.ownerId, lastOpenedAt: '2026-11-28T09:00:00Z' }],
  });
  const table = () => screen.getByRole('table', { name: 'Clients' });
  const cells = (name: string) => within(within(table()).getByText(name).closest('tr')!).getAllByRole('cell').map((c) => c.textContent);
  const order = () => within(table()).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')[0].textContent);

  it('shows each household’s people, current case, base scenario and when it was last opened', async () => {
    renderCashFlow('/cash-flow', data());
    await screen.findByText('Smith household');
    expect(screen.getByText('2 households')).toBeTruthy();
    const [, ref, people, kase, scenario, opened] = cells('Smith household');
    expect([ref, people, kase, scenario]).toEqual(['SMI-001', expect.stringMatching(/^Ann \d+$/), 'Model 2026Active', 'Base +1 more']);
    expect(opened).toBe(formatDay('2026-11-28T09:00:00Z'));
    expect(cells('Jones household').slice(2, 6)).toEqual(['—', 'No case yet', '—', 'Never']);
  });

  it('gets everything in five requests, not one set per client', async () => {
    const fake = renderCashFlow('/cash-flow', data());
    await screen.findByText('Smith household');
    expect(fake.repo.people.listAll).toHaveBeenCalledTimes(1);
    expect(fake.repo.cases.listAll).toHaveBeenCalledTimes(1);
    expect(fake.repo.scenarios.listAll).toHaveBeenCalledTimes(1);
    expect(fake.repo.clientOpens.list).toHaveBeenCalledTimes(1);
    expect(fake.repo.people.listByClient).not.toHaveBeenCalled();
    expect(fake.repo.cases.listByClient).not.toHaveBeenCalled();
  });

  it('sorts by a column heading, saying which way', async () => {
    renderCashFlow('/cash-flow', data());
    await screen.findByText('Smith household');
    expect(order()).toEqual(['Jones household', 'Smith household']);
    const household = screen.getByRole('columnheader', { name: /Household/ });
    expect(household.getAttribute('aria-sort')).toBe('ascending');
    fireEvent.click(within(household).getByRole('button'));
    expect(household.getAttribute('aria-sort')).toBe('descending');
    expect(order()).toEqual(['Smith household', 'Jones household']);
    const opened = screen.getByRole('columnheader', { name: /Last opened/ });
    fireEvent.click(within(opened).getByRole('button'));
    expect(opened.getAttribute('aria-sort')).toBe('descending'); // most recent first
    expect(household.getAttribute('aria-sort')).toBe('none');
    expect(order()).toEqual(['Smith household', 'Jones household']);
  });

  it('clicking anywhere on a row opens the client', async () => {
    renderCashFlow('/cash-flow', data());
    fireEvent.click(await screen.findByText('No case yet'));
    await waitFor(() => expect(currentPath()).toBe(`/cash-flow/clients/${jones.id}`));
  });

  it('opening a client records it, and the table then shows when', async () => {
    const fake = renderCashFlow(`/cash-flow/clients/${jones.id}`, data());
    await waitFor(() => expect(fake.repo.clientOpens.markOpened).toHaveBeenCalledWith(jones.id));
    cleanup();
    renderCashFlow('/cash-flow', fake);
    await screen.findByText('Jones household');
    // the fake's clock, not today's: the table shows whatever was recorded
    const recorded = fake.db.clientOpens.find((o) => o.clientId === jones.id)!.lastOpenedAt;
    expect(cells('Jones household')[5]).toBe(formatDay(recorded));
    expect(cells('Jones household')[5]).not.toBe('Never');
  });

  it('a case or scenario page records its client too; an unknown client isn’t recorded', async () => {
    const fake = renderCashFlow(`/cash-flow/cases/${model.id}`, data());
    await waitFor(() => expect(fake.repo.clientOpens.markOpened).toHaveBeenCalledWith(smith.id));
    cleanup();
    const other = renderCashFlow('/cash-flow/clients/00000000-0000-4000-8000-0000000000ff', data());
    await screen.findByText(/Client not found|not found/i);
    expect(other.repo.clientOpens.markOpened).not.toHaveBeenCalled();
  });
});
