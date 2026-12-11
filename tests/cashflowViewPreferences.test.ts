import { describe, expect, it } from 'vitest';
import { fakeRepository } from './cashflow/fakeRepository';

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
