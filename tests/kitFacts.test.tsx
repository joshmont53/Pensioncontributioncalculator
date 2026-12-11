// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { ViewSwitch } from '../src/app/kit';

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
