// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import type { Session } from '@supabase/supabase-js';
import { AuthProvider, type AuthClient } from '../src/app/cashflow/auth/AuthProvider';
import { CashFlowRoutes } from '../src/app/cashflow/CashFlowApp';
import { RepositoryError } from '../src/app/cashflow/data/errors';
import { RepositoryProvider } from '../src/app/cashflow/data/RepositoryProvider';
import { matchesSearch } from '../src/app/cashflow/clients';
import {
  fakeRepository, makeCase, makeClient, makePerson, makeRelationship, type FakeData,
} from './cashflow/fakeRepository';

// FAT-44: client list and client page. Supabase is replaced by an in-memory
// repository and a signed-in fake auth client.

function signedIn(): AuthClient {
  const session = { user: { id: 'u1', email: 'adviser@example.com' } } as unknown as Session;
  return {
    getSession: async () => ({ data: { session }, error: null }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    signInWithOtp: async () => ({ data: {}, error: null }),
    signOut: async () => ({ error: null }),
  } as unknown as AuthClient;
}

function CurrentPath() {
  return <div data-testid="path">{useLocation().pathname}</div>;
}

function renderAt(path: string, data: FakeData = {}) {
  const fake = fakeRepository(data);
  render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider auth={signedIn()}>
        <RepositoryProvider repository={fake.repository}>
          <Routes>
            <Route path="/cash-flow/*" element={<CashFlowRoutes />} />
          </Routes>
          <CurrentPath />
        </RepositoryProvider>
      </AuthProvider>
    </MemoryRouter>,
  );
  return fake;
}

const path = () => screen.getByTestId('path').textContent;
const rowNames = () => screen.getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')[0].textContent);

afterEach(cleanup);

describe('client search', () => {
  const c = makeClient({ name: 'Mr & Mrs Smith', adviserReference: 'SMI-001' });
  it.each([
    ['', true], ['  ', true], ['smith', true], ['MRS SM', true], ['  smith  ', true], ['smi-0', true],
    ['jones', false], ['002', false],
  ])('"%s" → %s', (q, expected) => expect(matchesSearch(c, q)).toBe(expected));

  it('copes with no reference', () => {
    expect(matchesSearch(makeClient({ name: 'Brown', adviserReference: null }), 'x')).toBe(false);
  });
});

describe('client list', () => {
  const smith = makeClient({ name: 'Mr & Mrs Smith', adviserReference: 'SMI-001' });
  const jones = makeClient({ name: 'Jones family', adviserReference: 'JON-001' });
  const old = makeClient({ name: 'Archived household', archivedAt: '2026-11-01T10:00:00Z' });

  it('lists active clients by name and hides archived ones', async () => {
    renderAt('/cash-flow', { clients: [smith, jones, old] });
    await screen.findByText('Mr & Mrs Smith');
    expect(rowNames()).toEqual(['Jones family', 'Mr & Mrs Smith']);
    expect(screen.getByText('JON-001')).toBeTruthy();
  });

  it('filters as you type, by name or reference', async () => {
    renderAt('/cash-flow', { clients: [smith, jones] });
    await screen.findByText('Mr & Mrs Smith');
    const search = screen.getByLabelText('Search clients');
    fireEvent.change(search, { target: { value: 'jon-' } });
    expect(rowNames()).toEqual(['Jones family']);
    fireEvent.change(search, { target: { value: 'nobody' } });
    expect(screen.getByText('No clients match “nobody”.')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('shows a getting-started message when there are no clients', async () => {
    renderAt('/cash-flow');
    expect(await screen.findByText('No clients yet')).toBeTruthy();
    expect(screen.getByText('Create your first client')).toBeTruthy();
  });

  it('shows archived clients with "Show archived" and restores them', async () => {
    const fake = renderAt('/cash-flow', { clients: [smith, old] });
    await screen.findByText('Mr & Mrs Smith');
    expect(screen.queryByText('Archived household')).toBeNull();

    fireEvent.click(screen.getByLabelText('Show archived'));
    expect(await screen.findByText('Archived household')).toBeTruthy();
    expect(fake.repo.clients.list).toHaveBeenLastCalledWith({ includeArchived: true });
    expect(screen.getByText('Archived')).toBeTruthy();

    fireEvent.click(screen.getByLabelText('Restore Archived household'));
    await waitFor(() => expect(screen.queryByText('Archived')).toBeNull());
    expect(fake.db.clients.find((c) => c.id === old.id)?.archivedAt).toBeNull();
  });

  it('shows a load error with Try again, which retries', async () => {
    const fake = fakeRepository({ clients: [smith] });
    fake.repo.clients.list.mockRejectedValueOnce(new RepositoryError('unknown', 'Something went wrong saving your changes.'));
    render(
      <MemoryRouter initialEntries={['/cash-flow']}>
        <AuthProvider auth={signedIn()}>
          <RepositoryProvider repository={fake.repository}>
            <Routes>
              <Route path="/cash-flow/*" element={<CashFlowRoutes />} />
            </Routes>
          </RepositoryProvider>
        </AuthProvider>
      </MemoryRouter>,
    );
    expect(await screen.findByRole('alert')).toBeTruthy();
    fireEvent.click(screen.getByText('Try again'));
    expect(await screen.findByText('Mr & Mrs Smith')).toBeTruthy();
    expect(fake.repo.clients.list).toHaveBeenCalledTimes(2);
  });
});

describe('creating a client', () => {
  it('requires a name and sends nothing until one is given', async () => {
    const fake = renderAt('/cash-flow');
    fireEvent.click(await screen.findByText('New client'));
    fireEvent.click(screen.getByText('Create client'));
    expect(await screen.findByText('Name is required')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: '   ' } });
    fireEvent.click(screen.getByText('Create client'));
    expect(await screen.findByText('Name is required')).toBeTruthy();
    expect(fake.repo.clients.create).not.toHaveBeenCalled();
  });

  it('saves the client (blank optional fields as null) and opens its page', async () => {
    const fake = renderAt('/cash-flow');
    fireEvent.click(await screen.findByText('New client'));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: '  Mr & Mrs Smith ' } });
    fireEvent.change(screen.getByLabelText('Adviser reference (optional)'), { target: { value: 'SMI-001' } });
    fireEvent.click(screen.getByText('Create client'));

    expect(await screen.findByRole('heading', { name: 'Mr & Mrs Smith' })).toBeTruthy();
    expect(fake.repo.clients.create).toHaveBeenCalledWith({ name: 'Mr & Mrs Smith', adviserReference: 'SMI-001', notes: null });
    expect(path()).toBe(`/cash-flow/clients/${fake.db.clients[0].id}`);
  });

  it('keeps the dialog open and shows the error if saving fails', async () => {
    const fake = renderAt('/cash-flow');
    fake.repo.clients.create.mockRejectedValueOnce(new RepositoryError('permission', "You don't have permission to do that."));
    fireEvent.click(await screen.findByText('New client'));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Smith' } });
    fireEvent.click(screen.getByText('Create client'));
    expect(await screen.findByText("You don't have permission to do that.")).toBeTruthy();
    expect(screen.getByLabelText('Name')).toBeTruthy();
    expect(path()).toBe('/cash-flow');
  });
});

describe('client page', () => {
  const smith = makeClient({ name: 'Mr & Mrs Smith', adviserReference: 'SMI-001', notes: 'Met at review' });
  const ann = makePerson(smith.id, { firstName: 'Ann', lastName: 'Smith', isClient: true, dateOfBirth: '1965-04-06', sex: 'female' });
  const bob = makePerson(smith.id, { firstName: 'Bob', lastName: 'Smith', isClient: true, dateOfBirth: '1963-11-20', sex: 'male' });
  const data = (): FakeData => ({
    clients: [{ ...smith }],
    people: [ann, bob],
    relationships: [makeRelationship(smith.id, ann.id, bob.id, { relationshipType: 'civil_partner' })],
    cases: [makeCase(smith.id, { name: 'Model 2026', valuationDate: '2026-12-01', startTaxYear: 2026 })],
  });
  const at = `/cash-flow/clients/${smith.id}`;

  it('shows the household, people, relationships and cases', async () => {
    renderAt(at, data());
    expect(await screen.findByRole('heading', { name: 'Mr & Mrs Smith' })).toBeTruthy();
    expect(screen.getByText('Ref: SMI-001')).toBeTruthy();
    expect(screen.getByText('Met at review')).toBeTruthy();
    expect(screen.getByText('Ann Smith')).toBeTruthy();
    expect(screen.getByText('Born 6 Apr 1965')).toBeTruthy();
    expect(screen.getAllByText('Client')).toHaveLength(2);
    expect(screen.getByText('Ann Smith is the civil partner of Bob Smith')).toBeTruthy();
    expect(screen.getByText('Model 2026')).toBeTruthy();
    expect(screen.getByText('Valued 1 Dec 2026 · from 2026/27')).toBeTruthy();
  });

  it('shows empty sections for a new client', async () => {
    renderAt(at, { clients: [{ ...smith }] });
    expect(await screen.findByText('No people added yet.')).toBeTruthy();
    expect(screen.getByText('No relationships recorded yet.')).toBeTruthy();
    expect(screen.getByText('No cases yet.')).toBeTruthy();
  });

  it('links back to the client list', async () => {
    renderAt(at, data());
    await screen.findByRole('heading', { name: 'Mr & Mrs Smith' });
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getByText('Clients'));
    expect(await screen.findByLabelText('Search clients')).toBeTruthy();
    expect(path()).toBe('/cash-flow');
  });

  it('renames the client', async () => {
    const fake = renderAt(at, data());
    fireEvent.click(await screen.findByText('Edit'));
    const name = screen.getByLabelText('Name') as HTMLInputElement;
    expect(name.value).toBe('Mr & Mrs Smith');
    fireEvent.change(name, { target: { value: 'Smith household' } });
    fireEvent.click(screen.getByText('Save changes'));
    expect(await screen.findByRole('heading', { name: 'Smith household' })).toBeTruthy();
    expect(fake.repo.clients.update).toHaveBeenCalledWith(smith.id, { name: 'Smith household', adviserReference: 'SMI-001', notes: 'Met at review' });
  });

  it('archives only after confirmation, then returns to the list without it', async () => {
    const fake = renderAt(at, data());
    fireEvent.click(await screen.findByText('Archive'));
    fireEvent.click(screen.getByText('Cancel'));
    expect(fake.repo.clients.archive).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText('Archive'));
    fireEvent.click(screen.getByText('Archive client'));
    expect(await screen.findByText('No clients yet')).toBeTruthy();
    expect(path()).toBe('/cash-flow');
    expect(fake.db.clients[0].archivedAt).not.toBeNull();
  });

  it('shows a banner on an archived client and restores it', async () => {
    const fake = renderAt(at, { ...data(), clients: [{ ...smith, archivedAt: '2026-11-01T10:00:00Z' }] });
    expect(await screen.findByText(/This client was archived on 1 Nov 2026/)).toBeTruthy();
    fireEvent.click(screen.getByText('Restore'));
    await waitFor(() => expect(screen.queryByText(/This client was archived/)).toBeNull());
    expect(screen.getByText('Archive')).toBeTruthy();
    expect(fake.db.clients[0].archivedAt).toBeNull();
  });

  it('says "Client not found" for an unknown id', async () => {
    renderAt('/cash-flow/clients/00000000-0000-4000-8000-999999999999', data());
    expect(await screen.findByText('Client not found')).toBeTruthy();
  });

  it('does not query the database for a malformed id', async () => {
    const fake = renderAt('/cash-flow/clients/not-an-id', data());
    expect(await screen.findByText('Client not found')).toBeTruthy();
    expect(fake.repo.clients.get).not.toHaveBeenCalled();
  });
});
