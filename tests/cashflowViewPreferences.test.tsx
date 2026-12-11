// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ViewMode } from '@calc/core';
import { RepositoryProvider } from '../src/app/cashflow/data/RepositoryProvider';
import { ViewPreferencesProvider } from '../src/app/cashflow/data/ViewPreferencesProvider';
import { useViewPreference } from '../src/app/cashflow/hooks/useViewPreference';
import { fakeRepository, OWNER } from './cashflow/fakeRepository';

afterEach(cleanup);

// FAT-184: the in-memory stand-in for the remembered views, as screen tests use it.

describe('fake viewPreferences', () => {
  it('set then list returns the saved view per key', async () => {
    const { repo } = fakeRepository();
    await repo.viewPreferences.set('facts.income', 'table');
    await repo.viewPreferences.set('facts.people', 'cards');
    expect((await repo.viewPreferences.list()).map((p) => [p.viewKey, p.view]).sort()).toEqual([['facts.income', 'table'], ['facts.people', 'cards']]);
  });

  it('set replaces the view for a key', async () => {
    const { repo, db } = fakeRepository();
    await repo.viewPreferences.set('facts.income', 'table');
    await repo.viewPreferences.set('facts.income', 'visual');
    expect(db.viewPreferences.map((p) => [p.viewKey, p.view])).toEqual([['facts.income', 'visual']]);
  });

  it('set refuses an unknown view or a badly formed key', async () => {
    const { repo } = fakeRepository();
    await expect(repo.viewPreferences.set('facts.income', 'diagram' as 'cards')).rejects.toMatchObject({ code: 'validation' });
    await expect(repo.viewPreferences.set('Facts Income', 'table')).rejects.toMatchObject({ code: 'validation' });
  });
});

const saved = (viewKey: string, view: ViewMode) => ({ ownerId: OWNER, viewKey, view, updatedAt: '2026-12-11T10:00:00Z' });

function Tab({ name = 'tab', viewKey = 'facts.income', views = ['cards', 'table', 'visual'] as ViewMode[], fallback = 'cards' as ViewMode }) {
  const [view, setView] = useViewPreference(viewKey, views, fallback);
  return (
    <div>
      <output aria-label={name}>{view}</output>
      {views.map((v) => <button key={v} type="button" onClick={() => setView(v)}>{`${name} ${v}`}</button>)}
    </div>
  );
}

function renderTabs(fake: ReturnType<typeof fakeRepository>, ...tabs: Parameters<typeof Tab>[0][]) {
  return render(<RepositoryProvider repository={fake.repository}>{tabs.map((t, i) => <Tab key={i} {...t} />)}</RepositoryProvider>);
}
const shown = (name = 'tab') => screen.getByRole('status', { name }).textContent;

describe('useViewPreference', () => {
  it('shows the saved view', async () => {
    renderTabs(fakeRepository({ viewPreferences: [saved('facts.income', 'table')] }), {});
    await waitFor(() => expect(shown()).toBe('table'));
  });

  it('shows the fallback while loading', () => {
    const fake = fakeRepository({ viewPreferences: [saved('facts.income', 'table')] });
    fake.repo.viewPreferences.list.mockImplementation(() => new Promise(() => {}));
    renderTabs(fake, { fallback: 'visual' });
    expect(shown()).toBe('visual');
  });

  it('switching saves the choice', async () => {
    const fake = fakeRepository();
    renderTabs(fake, {});
    fireEvent.click(screen.getByRole('button', { name: 'tab visual' }));
    expect(shown()).toBe('visual');
    await waitFor(() => expect(fake.repo.viewPreferences.set).toHaveBeenCalledWith('facts.income', 'visual'));
  });

  it('keeps the choice for the visit when saving fails', async () => {
    const fake = fakeRepository();
    fake.repo.viewPreferences.set.mockRejectedValue(new Error('offline'));
    renderTabs(fake, {});
    await waitFor(() => expect(fake.repo.viewPreferences.list).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('button', { name: 'tab visual' }));
    await act(async () => {});
    expect(shown()).toBe('visual');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it("useViewPreference ignores a saved view the tab doesn't offer", async () => {
    const fake = fakeRepository({ viewPreferences: [saved('facts.income', 'visual')] });
    renderTabs(fake, { views: ['cards', 'table'], fallback: 'cards' });
    await waitFor(() => expect(fake.repo.viewPreferences.list).toHaveBeenCalled());
    await act(async () => {});
    expect(shown()).toBe('cards');
  });

  it('one request per session; two users of a key agree', async () => {
    const fake = fakeRepository();
    renderTabs(fake, { name: 'a' }, { name: 'b' });
    fireEvent.click(screen.getByRole('button', { name: 'a table' }));
    expect(shown('a')).toBe('table');
    expect(shown('b')).toBe('table');
    await act(async () => {});
    expect(fake.repo.viewPreferences.list).toHaveBeenCalledTimes(1);
  });

  it('a choice made while loading is not overwritten by the load', async () => {
    const fake = fakeRepository({ viewPreferences: [saved('facts.income', 'table')] });
    let finish!: () => void;
    fake.repo.viewPreferences.list.mockImplementation(() => new Promise((res) => { finish = () => res([saved('facts.income', 'table')]); }));
    renderTabs(fake, {});
    fireEvent.click(screen.getByRole('button', { name: 'tab visual' }));
    await act(async () => finish());
    expect(shown()).toBe('visual');
  });

  it('a failed load falls back without an error', async () => {
    const fake = fakeRepository();
    fake.repo.viewPreferences.list.mockRejectedValue(new Error('offline'));
    renderTabs(fake, { fallback: 'table' });
    await act(async () => {});
    expect(shown()).toBe('table');
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'tab cards' }));
    expect(shown()).toBe('cards');
  });
});

describe('review fixes', () => {
  it('another adviser signing in gets their own saved views', async () => {
    const fake = fakeRepository();
    fake.repo.viewPreferences.list.mockResolvedValueOnce([]).mockResolvedValueOnce([saved('facts.income', 'table')]);
    const tree = (userId: string) => <ViewPreferencesProvider userId={userId} repository={() => fake.repository}><Tab /></ViewPreferencesProvider>;
    const { rerender } = render(tree('adviser-a'));
    await act(async () => {});
    expect(shown()).toBe('cards');
    rerender(tree('adviser-b'));
    await waitFor(() => expect(shown()).toBe('table'));
    expect(fake.repo.viewPreferences.list).toHaveBeenCalledTimes(2);
  });

  it('quick choices are saved in order, so the last one wins', async () => {
    const fake = fakeRepository();
    const pending: (() => void)[] = [];
    fake.repo.viewPreferences.set.mockImplementation(() => new Promise((res) => pending.push(() => res(saved('facts.income', 'cards')))));
    renderTabs(fake, {});
    await act(async () => {});
    fireEvent.click(screen.getByRole('button', { name: 'tab table' }));
    fireEvent.click(screen.getByRole('button', { name: 'tab visual' }));
    await act(async () => {});
    expect(fake.repo.viewPreferences.set).toHaveBeenCalledTimes(1);
    await act(async () => pending[0]());
    expect(fake.repo.viewPreferences.set).toHaveBeenCalledTimes(2);
    expect(fake.repo.viewPreferences.set).toHaveBeenLastCalledWith('facts.income', 'visual');
  });
});
