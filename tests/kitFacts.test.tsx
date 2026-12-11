// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { PageHeader, RecordGroup, RecordRow, ViewSwitch } from '../src/app/kit';

// FAT-184: the shared pieces of the restyled facts pages.

afterEach(cleanup);

describe('ViewSwitch', () => {
  it('ViewSwitch offers only the views given and reports the choice', () => {
    const onChange = vi.fn();
    render(<ViewSwitch label="Income view" value="cards" onChange={onChange} views={['cards', 'table']} />);
    const group = screen.getByRole('group', { name: 'Income view' });
    expect(within(group).getByRole('button', { name: 'Cards' }).getAttribute('aria-pressed')).toBe('true');
    expect(within(group).getByRole('button', { name: 'Table' }).getAttribute('aria-pressed')).toBe('false');
    expect(within(group).queryByRole('button', { name: 'Visual' })).toBeNull();
    fireEvent.click(within(group).getByRole('button', { name: 'Table' }));
    expect(onChange).toHaveBeenCalledWith('table');
  });

  it('offers all three views by default', () => {
    render(<ViewSwitch label="View" value="visual" onChange={() => {}} />);
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Cards', 'Table', 'Visual']);
  });
});

describe('grouped record list', () => {
  it('RecordGroup is a named section with its total', () => {
    render(<RecordGroup title="Employment" total="£100,000"><p>rows</p></RecordGroup>);
    const region = screen.getByRole('region', { name: 'Employment' });
    expect(within(region).getByText('£100,000')).toBeTruthy();
    expect(within(region).getByText('rows')).toBeTruthy();
  });

  it('RecordRow is one keyboard-reachable button that selects the record', () => {
    const onSelect = vi.fn();
    render(<RecordRow title="Ann’s salary" sub="Rises 3% a year until 2041" value="£45,000 a year" tags={['Earnings', 'PAYE']} onSelect={onSelect} />);
    const row = screen.getByRole('button', { name: /Ann’s salary.*£45,000 a year/ });
    expect(row.getAttribute('type')).toBe('button');
    expect(within(row).getByText('Earnings')).toBeTruthy();
    expect(within(row).getByText('PAYE')).toBeTruthy();
    fireEvent.click(row);
    expect(onSelect).toHaveBeenCalled();
    expect(row.getAttribute('aria-current')).toBeNull();
  });

  it('RecordRow marks the open record', () => {
    render(<RecordRow title="Bob’s salary" onSelect={() => {}} selected />);
    expect(screen.getByRole('button', { name: /Bob’s salary/ }).getAttribute('aria-current')).toBe('true');
  });

  it('PageHeader shows the title as the page heading with its actions', () => {
    render(<PageHeader title="Income" description="Earnings, pensions in payment and other income." actions={<button type="button">Add income</button>} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Income' })).toBeTruthy();
    expect(screen.getByText('Earnings, pensions in payment and other income.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add income' })).toBeTruthy();
  });
});
