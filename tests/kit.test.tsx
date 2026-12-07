// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { formatDate, formatMoney, formatPounds, formatPoundsShort, formatRate } from '../src/app/format';
import {
  Badge, Button, ConfirmDialog, EmptyState, ErrorState, FormDialog, KeyFigure, LoadingState, SegmentedControl, SegmentedLinks, TabLinks, TabList,
} from '../src/app/kit';
import { color, cssVar } from '../src/app/kit/tokens';

// FAT-150: the design tokens and shared components.

afterEach(cleanup);

describe('tokens', () => {
  const css = readFileSync(resolve(__dirname, '../src/styles/theme.css'), 'utf8');

  it.each(Object.entries(color))('%s matches its CSS variable', (name, value) => {
    const m = css.match(new RegExp(`${cssVar(name as keyof typeof color)}:\\s*(#[0-9a-f]{6})`, 'i'));
    expect(m?.[1].toLowerCase()).toBe(value);
  });

  it('muted text is readable on white and on the muted surface (WCAG AA, 4.5:1)', () => {
    const lum = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
    for (const [fg, bg] of [[color.inkMuted, color.surface], [color.inkMuted, color.surfaceMuted], [color.warn, color.warnSoft], [color.danger, color.dangerSoft], [color.brand, color.brandSoft], [color.info, color.infoSoft]]) {
      expect(ratio(fg, bg), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('format: one place, unchanged output', () => {
  it.each([
    [formatMoney(55000), '£55,000'], [formatMoney(1234.5), '£1,234.50'],
    [formatPounds(45357.4), '£45,357'], [formatPounds(-0.4), '£0'],
    [formatPoundsShort(140000), '£140k'], [formatPoundsShort(1_250_000), '£1.3m'], [formatPoundsShort(950), '£950'],
    [formatRate(0.035), '3.5%'], [formatDate('2026-04-06'), '6 Apr 2026'], [formatDate(null), '—'],
  ])('%s', (actual, expected) => expect(actual).toBe(expected));
});

describe('components', () => {
  it('Button defaults to type="button" so it never submits a form by accident', () => {
    render(<Button>Go</Button>);
    expect(screen.getByRole('button', { name: 'Go' }).getAttribute('type')).toBe('button');
  });

  it('SegmentedControl is a labelled group of pressed/unpressed buttons', () => {
    const onChange = vi.fn();
    render(<SegmentedControl label="Money" value="a" onChange={onChange} options={[{ value: 'a', label: 'Each year' }, { value: 'b', label: 'Today' }]} />);
    const group = screen.getByRole('group', { name: 'Money' });
    expect(within(group).getByRole('button', { name: 'Each year' }).getAttribute('aria-pressed')).toBe('true');
    expect(within(group).getByRole('button', { name: 'Today' }).getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: 'Today' }));
    expect(onChange).toHaveBeenCalledWith('b');
  });

  it('TabList marks the selected tab; TabLinks and SegmentedLinks mark the current page', () => {
    render(
      <MemoryRouter>
        <TabList label="Detail" value="x" onChange={() => {}} tabs={[{ id: 'x', label: 'X' }, { id: 'y', label: 'Y' }]} />
        <TabLinks label="Scenarios" items={[{ key: '1', to: '/a', label: 'Base', current: true }, { key: '2', to: '/b', label: 'Other', current: false }]} />
        <SegmentedLinks label="Views" items={[{ key: 't', to: '/t', label: 'Timeline', current: false }, { key: 'a', to: '/a2', label: 'Assumptions', current: true }]} />
      </MemoryRouter>,
    );
    expect(screen.getByRole('tab', { name: 'X' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('link', { name: 'Base' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('link', { name: 'Other' }).getAttribute('aria-current')).toBeNull();
    expect(within(screen.getByRole('navigation', { name: 'Views' })).getByRole('link', { name: 'Assumptions' }).getAttribute('aria-current')).toBe('page');
  });

  it('states: loading is a status, errors are alerts with a retry', () => {
    const retry = vi.fn();
    render(<><LoadingState /><ErrorState message="Network down" onRetry={retry} /><EmptyState title="No clients yet">Add one.</EmptyState></>);
    expect(screen.getByRole('status').textContent).toBe('Loading…');
    expect(within(screen.getByRole('alert')).getByText('Network down')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalled();
    expect(screen.getByText('No clients yet')).toBeTruthy();
  });

  it('Badge and KeyFigure show their words', () => {
    render(<><Badge tone="warn">Draft</Badge><KeyFigure label="Net income" value="£63,686" /></>);
    expect(screen.getByText('Draft')).toBeTruthy();
    expect(screen.getByText('£63,686')).toBeTruthy();
  });

  it('FormDialog: title, description, Cancel closes, the save button submits', () => {
    const onOpenChange = vi.fn();
    const onSubmit = vi.fn((e: Event) => e.preventDefault());
    render(<FormDialog open onOpenChange={onOpenChange} title="New client" description="A household." onSubmit={onSubmit} submitLabel="Create"><input aria-label="Name" /></FormDialog>);
    const dialog = screen.getByRole('dialog', { name: 'New client' });
    expect(within(dialog).getByText('A household.')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create' }));
    expect(onSubmit).toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('ConfirmDialog confirms', () => {
    const onConfirm = vi.fn();
    render(<ConfirmDialog open onOpenChange={() => {}} title="Archive Ann?" description="They can be restored." confirmLabel="Archive" onConfirm={onConfirm} />);
    fireEvent.click(screen.getByRole('button', { name: 'Archive' }));
    expect(onConfirm).toHaveBeenCalled();
  });
});
