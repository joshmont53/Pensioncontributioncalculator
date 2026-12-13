import { describe, expect, it } from 'vitest';
import { laterSection, SECTIONS, sectionForPanel, sectionPath } from '../src/app/cashflow/workspace/sections';

// FAT-185: one list of the sidebar's sections, as on the Sidebar board.

describe('sidebar sections', () => {
  it("the sidebar lists Plan then Facts in the board's order", () => {
    expect(SECTIONS.filter((s) => s.group === 'plan').map((s) => s.label)).toEqual(['Cash flow', 'Goals', 'Compare scenarios', 'Stress tests']);
    expect(SECTIONS.filter((s) => s.group === 'facts').map((s) => s.label)).toEqual([
      'People', 'Income', 'Pensions', 'Contributions', 'Spending', 'Assets', 'Transfers', 'Liabilities', 'Protection',
    ]);
    expect(SECTIONS.findIndex((s) => s.group === 'facts')).toBe(4); // Plan first
  });

  it('placeholders name their phase', () => {
    const when = Object.fromEntries(SECTIONS.map((s) => [s.key, s.later?.when ?? null]));
    expect(when).toEqual({
      cashflow: null, goals: 'Phase 7b', compare: 'Phase 7', 'stress-tests': 'Phase 8c',
      people: null, income: null, pensions: null, contributions: null, spending: null, assets: null,
      transfers: null, liabilities: null, protection: null,
    });
  });

  it("sectionPath gives each section's address", () => {
    expect(sectionPath('c1', 's1', 'cashflow')).toBe('/cash-flow/cases/c1/scenarios/s1');
    expect(sectionPath('c1', 's1', 'income')).toBe('/cash-flow/cases/c1/scenarios/s1/income');
    expect(sectionPath('c1', 's1', 'stress-tests')).toBe('/cash-flow/cases/c1/scenarios/s1/stress-tests');
  });

  it('laterSection finds placeholders only', () => {
    expect(laterSection('goals')?.label).toBe('Goals');
    expect(laterSection('protection')).toBeNull(); // FAT-104: a page of its own
    expect(laterSection('spending')).toBeNull(); // FAT-100: a page of its own
    expect(laterSection('income')).toBeNull();
    expect(laterSection('transfers')).toBeNull(); // FAT-189: a page of its own
    expect(laterSection('nonsense')).toBeNull();
    expect(laterSection('')).toBeNull();
  });

  it('sectionForPanel maps old ?panel= values', () => {
    expect(sectionForPanel('income')).toBe('income');
    expect(sectionForPanel('expenditure')).toBe('spending');
    expect(sectionForPanel('goals')).toBe('goals');
    expect(sectionForPanel('protection')).toBe('protection');
    expect(sectionForPanel('foo')).toBeNull();
    expect(sectionForPanel(null)).toBeNull();
  });
});
