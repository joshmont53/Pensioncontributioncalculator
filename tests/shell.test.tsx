// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation, useRoutes } from 'react-router';
import { RepositoryError } from '../src/app/cashflow/data/errors';
import { hasStoredSession } from '../src/app/layout/TopBar';
import { appRoutes } from '../src/app/routes';
import { makeClient } from './cashflow/fakeRepository';
import { currentPath, renderCashFlow } from './cashflow/renderCashFlow';

// FAT-151: one top bar across the app. Calculators stay public; Home, Clients,
// client search and the account menu appear once signed in.

beforeEach(() => localStorage.clear());
afterEach(cleanup);

const smith = makeClient({ name: 'Mr & Mrs Smith', adviserReference: 'SMI-001' });
const smyth = makeClient({ name: 'Smyth family', adviserReference: 'SMY-002' });
const jones = makeClient({ name: 'Jones family', adviserReference: 'JON-001' });
const gone = makeClient({ name: 'Smithson (archived)', archivedAt: '2026-11-01T10:00:00Z' });

describe('signed out, on the public pages', () => {
  function App() {
    return useRoutes(appRoutes);
  }
  const renderApp = (path: string) => render(<MemoryRouter initialEntries={[path]}><App /></MemoryRouter>);

  it.each([
    ['/', 'Calculator Suite'],
    ['/pension-calculator', 'Pension contribution calculator'],
    ['/student-loan-calculator', 'Student loan calculator'],
  ])('%s still opens, under the top bar', async (path, heading) => {
    renderApp(path);
    expect(await screen.findByRole('heading', { level: 1, name: heading })).toBeTruthy();
    const bar = screen.getByRole('banner');
    expect(within(bar).getByRole('button', { name: 'Tools' })).toBeTruthy();
    expect(within(bar).getByRole('link', { name: 'Sign in' }).getAttribute('href')).toBe('/cash-flow/login');
    // nothing that needs an adviser
    expect(within(bar).queryByRole('navigation', { name: 'Main' })).toBeNull();
    expect(within(bar).queryByRole('combobox', { name: 'Find a client' })).toBeNull();
    expect(within(bar).queryByRole('button', { name: 'Account' })).toBeNull();
  });

  it.each([
    ['/pension-calculator/results', '/pension-calculator', 'Pension contribution calculator'],
    ['/student-loan-calculator/results', '/student-loan-calculator', 'Student loan calculator'],
  ])('the old results address %s lands on the one-page calculator (FAT-157)', async (from, to, heading) => {
    function Where() {
      return <p data-testid="where">{useLocation().pathname}</p>;
    }
    render(<MemoryRouter initialEntries={[from]}><App /><Where /></MemoryRouter>);
    expect(await screen.findByRole('heading', { level: 1, name: heading })).toBeTruthy();
    expect(screen.getByTestId('where').textContent).toBe(to);
  });

  it('the Tools menu opens the two calculators, and only those', async () => {
    renderApp('/');
    fireEvent.click(await screen.findByRole('button', { name: 'Tools' }));
    const menu = await screen.findByRole('menu', { name: 'Tools' });
    const items = within(menu).getAllByRole('menuitem');
    expect(items.map((i) => [i.textContent, i.getAttribute('href')])).toEqual([
      ['Pension contribution calculator', '/pension-calculator'],
      ['Student loan calculator', '/student-loan-calculator'],
    ]);
    fireEvent.click(items[1]);
    expect(await screen.findByRole('heading', { level: 1, name: 'Student loan calculator' })).toBeTruthy();
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('knows someone has signed in before from Supabase’s stored session', () => {
    expect(hasStoredSession()).toBe(false);
    localStorage.setItem('cashflow.auth.next', '/cash-flow');
    expect(hasStoredSession()).toBe(false);
    localStorage.setItem('sb-abcd1234-auth-token', '{}');
    expect(hasStoredSession()).toBe(true);
  });
});

describe('signed in', () => {
  it('adds Home, Clients, search and the account menu; Clients is current in the cash flow area', async () => {
    renderCashFlow('/cash-flow', { clients: [smith] });
    const nav = await screen.findByRole('navigation', { name: 'Main' });
    expect(within(nav).getByRole('link', { name: 'Home' }).getAttribute('href')).toBe('/');
    expect(within(nav).getByRole('link', { name: 'Clients' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('combobox', { name: 'Find a client' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Account' })).toBeTruthy();
  });

  const search = async () => {
    const box = await screen.findByRole('combobox', { name: 'Find a client' });
    fireEvent.focus(box);
    return box;
  };
  const options = () => within(screen.getByRole('listbox', { name: 'Matching clients' })).queryAllByRole('option').map((o) => o.textContent);

  it('finds clients by name or reference as you type, leaving out archived ones', async () => {
    renderCashFlow('/cash-flow/settings', { clients: [smith, smyth, jones, gone] });
    const box = await search();
    fireEvent.change(box, { target: { value: 'sm' } });
    await waitFor(() => expect(options()).toEqual(['Mr & Mrs SmithSMI-001', 'Smyth familySMY-002']));
    fireEvent.change(box, { target: { value: 'jon-0' } });
    expect(options()).toEqual(['Jones familyJON-001']);
    fireEvent.change(box, { target: { value: 'nobody' } });
    expect(screen.getByText('No clients match “nobody”.')).toBeTruthy();
  });

  it('Enter jumps straight to the highlighted client; arrows move the highlight', async () => {
    renderCashFlow('/cash-flow/settings', { clients: [smith, smyth] });
    const box = await search();
    fireEvent.change(box, { target: { value: 'sm' } });
    await waitFor(() => expect(options()).toHaveLength(2));
    expect(screen.getAllByRole('option')[0].getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    expect(screen.getAllByRole('option')[1].getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(box, { key: 'Enter' });
    await waitFor(() => expect(currentPath()).toBe(`/cash-flow/clients/${smyth.id}`));
    expect((box as HTMLInputElement).value).toBe('');
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('a click on a match opens that client', async () => {
    renderCashFlow('/cash-flow/settings', { clients: [smith, jones] });
    const box = await search();
    fireEvent.change(box, { target: { value: 'jones' } });
    fireEvent.mouseDown(await screen.findByRole('option', { name: /Jones family/ }));
    await waitFor(() => expect(currentPath()).toBe(`/cash-flow/clients/${jones.id}`));
  });

  it('"/" jumps to the search box, but types a slash inside other boxes', async () => {
    renderCashFlow('/cash-flow', { clients: [smith] });
    const box = await screen.findByRole('combobox', { name: 'Find a client' });
    act(() => { fireEvent.keyDown(document.body, { key: '/' }); });
    expect(document.activeElement).toBe(box);
    const other = screen.getByLabelText('Search clients');
    other.focus();
    fireEvent.keyDown(other, { key: '/' });
    expect(document.activeElement).toBe(other);
  });

  it('says so when the clients can’t be loaded', async () => {
    const fake = renderCashFlow('/cash-flow/settings', { clients: [smith] });
    fake.repository.clients.list.mockRejectedValueOnce(new RepositoryError('unknown', 'Couldn’t reach the server. Check your connection.'));
    const box = await search();
    fireEvent.change(box, { target: { value: 'smith' } });
    expect((await screen.findByRole('alert')).textContent).toContain('Couldn’t reach the server');
  });
});
