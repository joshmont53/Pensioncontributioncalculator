// @vitest-environment jsdom
import { useLayoutEffect } from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import StudentLoanCalculator from '../src/app/pages/StudentLoanCalculator';
import { StudentLoanProvider, useStudentLoanState } from '../src/app/context/StudentLoanContext';
import { visibleText } from './helpers';
import { beforeTexts, missingFigures } from './calculators/beforeFigures';

// Renders the student loan calculator with a range of inputs and snapshots
// every figure and sentence it shows. Since FAT-157 it is one page; each case
// also checks that every figure the old results page showed for the same
// inputs (tests/fixtures/calculators-before) is still shown: since FAT-165 corrected
// the calculations, only its years.

type StudentLoanState = ReturnType<typeof useStudentLoanState>;
type Inputs = (s: StudentLoanState) => void;

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
});

function Apply({ inputs }: { inputs: Inputs }) {
  const state = useStudentLoanState();
  useLayoutEffect(() => {
    // Pin the years so the snapshots don't depend on today's date.
    state.setStartYear(2026);
    state.setGraduationYear(2025);
    // The old page started in nominal £; the recorded cases set today's money themselves.
    state.setShowRealTerms(false);
    inputs(state);
  }, []);
  return null;
}

function renderPage(inputs: Inputs = () => {}) {
  const { container } = render(
    <MemoryRouter>
      <StudentLoanProvider>
        <Apply inputs={inputs} />
        <StudentLoanCalculator />
      </StudentLoanProvider>
    </MemoryRouter>,
  );
  return visibleText(container);
}

const CASES: Record<string, Inputs> = {
  defaults: () => {},
  'plan 5 with lump sum and extra monthly': s => {
    s.setLoanPlan(5);
    s.setLumpSumAmount(5000);
    s.setExtraMonthlyReal(200);
  },
  'high earner clears the loan, real terms': s => {
    s.setAnnualSalary(80000);
    s.setDebtAmount(30000);
    s.setExtraMonthlyReal(400);
    s.setShowRealTerms(true);
  },
  'advanced salary path': s => {
    s.setUseAdvancedSalary(true);
    s.setSalaryOverrides({ 3: 45000, 6: 60000 });
  },
  'lump sum exceeds debt': s => {
    s.setDebtAmount(8000);
    s.setLumpSumAmount(12000);
  },
  'invalid years': s => s.setGraduationYear(1980),
};

const before = beforeTexts('studentLoan');

afterEach(cleanup);

describe('student loan calculator', () => {
  for (const [name, inputs] of Object.entries(CASES)) {
    it(name, () => {
      const text = renderPage(inputs);
      // FAT-165 corrected the figures (thresholds, interest), so only the years are compared with the old page now.
      const years = (f: string) => !f.startsWith('£') && !f.endsWith('%');
      expect(missingFigures(before.get(`student loan results page > ${name}`)!, text).filter(years)).toEqual([]);
      expect(text).toMatchSnapshot();
    });
  }

  it('starts in today’s money, as in the mockup', () => {
    render(<MemoryRouter><StudentLoanProvider><StudentLoanCalculator /></StudentLoanProvider></MemoryRouter>);
    expect(screen.getByRole('button', { name: 'Today’s money' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getAllByText('in today’s money').length).toBe(2);
  });

  it('every old case is still checked', () => {
    // "details hidden" went with the Hide details button: every section is now always shown.
    expect([...before.keys()].filter((k) => !Object.keys(CASES).some((c) => k.endsWith(`> ${c}`)))).toEqual(['student loan results page > details hidden']);
  });
});
