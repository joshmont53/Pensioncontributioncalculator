// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { ChoiceField, ChoicePills, Field, PercentInput, InlineForm, MoneyInput, MoreDetail, PageHeader, PanelSection, RecordGroup, RecordPanel, RecordRow, ScenarioTabs, StepPage, SubCard, TypeTiles, ViewSwitch } from '../src/app/kit';
import { MemoryRouter } from 'react-router';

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

describe('record panel', () => {
  const panel = (over: Partial<Parameters<typeof RecordPanel>[0]> = {}) => {
    const props = { open: true, onOpenChange: vi.fn(), title: 'Ann’s salary', kicker: 'Income', onSave: vi.fn(), ...over };
    render(<RecordPanel {...props}><input aria-label="Amount" /></RecordPanel>);
    return props;
  };

  it('RecordPanel: a 580px dialog named by its title, with Save and Cancel', () => {
    const p = panel();
    const dialog = screen.getByRole('dialog', { name: 'Ann’s salary' });
    expect(dialog.className).toContain('sm:max-w-[580px]');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(p.onSave).toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(p.onOpenChange).toHaveBeenCalledWith(false);
    expect(within(dialog).queryByRole('button', { name: 'Archive' })).toBeNull();
    expect(within(dialog).queryByRole('button', { name: 'Delete' })).toBeNull();
  });

  it('RecordPanel uses the caller\'s save label', () => {
    panel({ saveLabel: 'Add income' });
    expect(screen.getByRole('button', { name: 'Add income' })).toBeTruthy();
  });

  it('RecordPanel in edit mode shows the type and Archive / Delete', () => {
    const onArchive = vi.fn();
    const onDelete = vi.fn();
    panel({ typeLabel: 'Employment', onArchive, onDelete });
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Employment')).toBeTruthy();
    expect(within(dialog).getByText('The type can’t change once saved.')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Archive' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    expect(onArchive).toHaveBeenCalled();
    expect(onDelete).toHaveBeenCalled();
  });

  it('RecordPanel disables Save while saving', () => {
    panel({ saving: true });
    expect((screen.getByRole('button', { name: /Sav/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('RecordPanel ignores a click outside', async () => {
    const p = panel();
    await new Promise((r) => setTimeout(r, 0)); // Radix listens for outside clicks from the next tick
    fireEvent.pointerDown(document.body);
    fireEvent.mouseDown(document.body);
    expect(p.onOpenChange).not.toHaveBeenCalledWith(false);
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(p.onOpenChange).toHaveBeenCalledWith(false);
  });

  it('RecordPanel keeps the footer out of the scrolling body', () => {
    panel();
    const body = screen.getByRole('dialog').querySelector('[data-panel-body]')!;
    expect(body.contains(screen.getByLabelText('Amount'))).toBe(true);
    expect(body.contains(screen.getByRole('button', { name: 'Save' }))).toBe(false);
  });

  it('TypeTiles marks the chosen type and groups the options', () => {
    const onChange = vi.fn();
    render(<TypeTiles value="employment" onChange={onChange} options={[
      { value: 'employment', label: 'Employment', description: 'A salary', group: 'Earnings' },
      { value: 'rental', label: 'Rental', group: 'Other income' },
    ]} />);
    const group = screen.getByRole('group', { name: 'What are you adding?' });
    expect(within(group).getByRole('button', { name: /Employment/ }).getAttribute('aria-pressed')).toBe('true');
    expect(within(group).getByRole('button', { name: /Rental/ }).getAttribute('aria-pressed')).toBe('false');
    expect(within(group).getByText('Earnings')).toBeTruthy();
    expect(within(group).getByText('Other income')).toBeTruthy();
    fireEvent.click(within(group).getByRole('button', { name: /Rental/ }));
    expect(onChange).toHaveBeenCalledWith('rental');
  });

  it('MoreDetail is closed by default and opens on click', () => {
    render(<MoreDetail><p>Salary sacrifice</p></MoreDetail>);
    const toggle = screen.getByRole('button', { name: /More detail/ });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByText('Salary sacrifice').closest('[hidden]')).not.toBeNull();
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('Salary sacrifice').closest('[hidden]')).toBeNull();
    expect(document.getElementById(toggle.getAttribute('aria-controls')!)?.contains(screen.getByText('Salary sacrifice'))).toBe(true);
  });
});

describe('scenario tabs on a record', () => {
  const scenarios = [{ id: 's1', name: 'Base' }, { id: 's2', name: 'Retire at 60' }];

  it("ScenarioTabs shows the selected scenario's content in a tab panel", () => {
    const onChange = vi.fn();
    render(<ScenarioTabs title="Withdrawals in each scenario" scenarios={scenarios} value="s1" onChange={onChange}><p>No withdrawals</p></ScenarioTabs>);
    expect(screen.getByRole('heading', { name: 'Withdrawals in each scenario' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Base' }).getAttribute('aria-selected')).toBe('true');
    expect(within(screen.getByRole('tabpanel', { name: 'Base' })).getByText('No withdrawals')).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Base' }).getAttribute('aria-controls')).toBe(screen.getByRole('tabpanel').id);
    fireEvent.click(screen.getByRole('tab', { name: 'Retire at 60' }));
    expect(onChange).toHaveBeenCalledWith('s2');
  });

  it('ScenarioTabs offers Add only when onAdd is given', () => {
    const onAdd = vi.fn();
    const { rerender } = render(<ScenarioTabs title="Withdrawals" scenarios={scenarios} value="s1" onChange={() => {}} addLabel="Add a withdrawal" onAdd={onAdd}>x</ScenarioTabs>);
    fireEvent.click(screen.getByRole('button', { name: 'Add a withdrawal' }));
    expect(onAdd).toHaveBeenCalled();
    rerender(<ScenarioTabs title="Withdrawals" scenarios={scenarios} value="s1" onChange={() => {}} addLabel="Add a withdrawal">x</ScenarioTabs>);
    expect(screen.queryByRole('button', { name: 'Add a withdrawal' })).toBeNull();
  });

  it('ScenarioTabs with one scenario still names it', () => {
    render(<ScenarioTabs title="Withdrawals" scenarios={[scenarios[0]]} value="s1" onChange={() => {}}>x</ScenarioTabs>);
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Base']);
    expect(screen.getByRole('tabpanel', { name: 'Base' })).toBeTruthy();
  });
});

describe('four-step add page', () => {
  const steps = [
    { id: 'what', label: 'What it is' }, { id: 'details', label: 'Details' },
    { id: 'scenarios', label: 'In each scenario' }, { id: 'check', label: 'Check and save' },
  ] as const;
  type Step = (typeof steps)[number]['id'];
  const page = (over: Partial<Parameters<typeof StepPage<Step>>[0]> = {}) => {
    const props = {
      crumb: { label: 'Assets', to: '/assets' }, title: 'Add an asset', steps: [...steps], current: 'details' as Step,
      onStep: vi.fn(), onNext: vi.fn(), preview: <p>Ann’s ISA, £20,000</p>, ...over,
    };
    render(<MemoryRouter><StepPage {...props}><input aria-label="Value" /></StepPage></MemoryRouter>);
    return props;
  };

  it('StepPage lists the steps and marks the current one', () => {
    page();
    const list = screen.getByRole('list', { name: 'Steps' });
    const items = within(list).getAllByRole('button');
    expect(items.map((b) => b.textContent)).toEqual(['1What it is', '2Details', '3In each scenario', '4Check and save']);
    expect(items.map((b) => b.getAttribute('aria-current'))).toEqual([null, 'step', null, null]);
    expect(screen.getByRole('heading', { level: 1, name: 'Add an asset' })).toBeTruthy();
  });

  it("StepPage disables steps that can't be visited", () => {
    const p = page({ canVisit: (id) => id !== 'check' });
    const check = screen.getByRole('button', { name: /Check and save/ }) as HTMLButtonElement;
    expect(check.disabled).toBe(true);
    fireEvent.click(check);
    expect(p.onStep).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /What it is/ }));
    expect(p.onStep).toHaveBeenCalledWith('what');
  });

  it('StepPage keeps the current step enabled even if canVisit says no', () => {
    page({ canVisit: () => false });
    expect((screen.getByRole('button', { name: /Details/ }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('StepPage shows the preview beside the form', () => {
    page();
    expect(within(screen.getByRole('complementary', { name: 'Preview' })).getByText('Ann’s ISA, £20,000')).toBeTruthy();
    expect(screen.getByRole('complementary', { name: 'Preview' }).contains(screen.getByLabelText('Value'))).toBe(false);
  });

  it('StepPage: Cancel goes back to the page it came from; Back and Next call their handlers', () => {
    const onBack = vi.fn();
    const p = page({ onBack, nextLabel: 'Save asset' });
    expect(screen.getByRole('link', { name: 'Cancel' }).getAttribute('href')).toBe('/assets');
    expect(screen.getByRole('link', { name: 'Assets' }).getAttribute('href')).toBe('/assets');
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(onBack).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Save asset' }));
    expect(p.onNext).toHaveBeenCalled();
  });

  it('StepPage hides Back without onBack and can disable Next', () => {
    page({ nextDisabled: true });
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
    expect((screen.getByRole('button', { name: 'Next' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('review fixes (kit)', () => {
  it('MoreDetail keeps what was typed when closed and opened again', () => {
    render(<MoreDetail><input aria-label="Salary sacrifice" /></MoreDetail>);
    const toggle = screen.getByRole('button', { name: /More detail/ });
    fireEvent.click(toggle);
    fireEvent.change(screen.getByLabelText('Salary sacrifice'), { target: { value: '3000' } });
    fireEvent.click(toggle);
    fireEvent.click(toggle);
    expect((screen.getByLabelText('Salary sacrifice') as HTMLInputElement).value).toBe('3000');
  });
});

describe('panel forms (FAT-186)', () => {
  it('InlineForm with formId has no buttons of its own and is submitted by the panel\'s Save', () => {
    const submit = vi.fn((e: { preventDefault: () => void }) => e.preventDefault());
    render(
      <RecordPanel open onOpenChange={vi.fn()} title="Edit X" formId="f1">
        <InlineForm formId="f1" label="Edit X form" onSubmit={submit} onCancel={vi.fn()} submitLabel="Save changes"><input aria-label="Name" /></InlineForm>
      </RecordPanel>,
    );
    const form = screen.getByRole('form', { name: 'Edit X form' });
    expect(within(form).queryByRole('button', { name: /Save|Cancel/ })).toBeNull();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save' }));
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it('InlineForm ignores a submit while saving', () => {
    const submit = vi.fn();
    render(<InlineForm label="F" onSubmit={submit} onCancel={vi.fn()} submitLabel="Save" saving><input aria-label="Name" /></InlineForm>);
    fireEvent.submit(screen.getByRole('form', { name: 'F' }));
    expect(submit).not.toHaveBeenCalled();
  });

  it('RecordRow uses its label as the button\'s name', () => {
    render(<RecordRow title="Ann Smith" sub="45" label="Open Ann Smith" onSelect={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Open Ann Smith' })).toBeTruthy();
  });

  it('RecordPanel shows its notice above the form', () => {
    render(<RecordPanel open onOpenChange={vi.fn()} title="Bob" onSave={vi.fn()} notice={<p>Archived</p>}><input aria-label="Name" /></RecordPanel>);
    const dialog = screen.getByRole('dialog', { name: 'Bob' });
    const notice = within(dialog).getByText('Archived');
    expect(notice.compareDocumentPosition(within(dialog).getByLabelText('Name')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('PageHeader puts the id on the heading', () => {
    render(<PageHeader id="people-title" title="People" />);
    expect(screen.getByRole('heading', { level: 1 }).id).toBe('people-title');
  });
});

describe('the person panel as on the board (FAT-186 follow-up)', () => {
  it('ChoicePills is a named group of pressed buttons, none pressed when nothing is chosen', () => {
    const onChange = vi.fn();
    const { rerender } = render(<ChoicePills label="Sex" options={[{ value: 'female', label: 'Female' }, { value: 'male', label: 'Male' }]} value={null} onChange={onChange} />);
    const group = within(screen.getByRole('group', { name: 'Sex' }));
    expect(group.getAllByRole('button').map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'false']);
    fireEvent.click(group.getByRole('button', { name: 'Male' }));
    expect(onChange).toHaveBeenCalledWith('male');
    rerender(<ChoicePills label="Sex" options={[{ value: 'female', label: 'Female' }, { value: 'male', label: 'Male' }]} value="male" onChange={onChange} />);
    expect(screen.getByRole('button', { name: 'Male' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('ChoicePills: a disabled pill can’t be picked (FAT-188)', () => {
    const onChange = vi.fn();
    render(<ChoicePills label="Plan" options={[{ value: 'p1', label: 'Plan 1', disabled: true }, { value: 'p2', label: 'Plan 2' }]} value={null} onChange={onChange} />);
    const held = screen.getByRole('button', { name: 'Plan 1' }) as HTMLButtonElement;
    expect(held.disabled).toBe(true);
    fireEvent.click(held);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('PanelSection: a titled section; with more, folded behind "More detail" in its header, kept mounted', () => {
    render(<PanelSection title="Brought forward" note="Per person." more><input aria-label="Capital losses" defaultValue="5" /></PanelSection>);
    expect(screen.getByRole('heading', { level: 3, name: 'Brought forward' })).toBeTruthy();
    expect(screen.getByText('Per person.')).toBeTruthy();
    const toggle = screen.getByRole('button', { name: 'More detail ▾' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByLabelText('Capital losses').closest('[hidden]')).not.toBeNull();
    fireEvent.click(toggle);
    expect(screen.getByRole('button', { name: 'Hide ▴' }).getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByLabelText('Capital losses').closest('[hidden]')).toBeNull();
  });

  it('PanelSection opens itself when told to (e.g. an error inside)', () => {
    render(<PanelSection title="Allowances" more forceOpen><input aria-label="LSA" /></PanelSection>);
    expect(screen.getByLabelText('LSA').closest('[hidden]')).toBeNull();
  });

  it('MoneyInput shows £ before the box', () => {
    render(<MoneyInput id="m" aria-label="Amount" value="5" onChange={vi.fn()} />);
    expect(screen.getByLabelText('Amount').parentElement?.textContent).toContain('£');
  });

  it('Field marks an optional field in the label', () => {
    render(<Field id="l" label="Last name" optional><input id="l" /></Field>);
    expect(screen.getByLabelText('Last name (optional)')).toBeTruthy();
  });

  it("RecordPanel doesn't cover the page: what's beside it stays usable, and × closes it", () => {
    const onOpenChange = vi.fn();
    render(<><button type="button">On the page</button><RecordPanel open onOpenChange={onOpenChange} kicker="People · Person" title="Edit: Ann Smith" onSave={vi.fn()}><input aria-label="First name" /></RecordPanel></>);
    expect(screen.getByRole('button', { name: 'On the page' })).toBeTruthy(); // not hidden from assistive tech
    expect(screen.getByRole('heading', { level: 2, name: 'Edit: Ann Smith' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});

describe('SubCard (FAT-187, boards FactPensions and FactPeople)', () => {
  const items = [{ key: 'a', text: 'Drawdown from 60', editLabel: 'Edit: Drawdown from 60', onEdit: vi.fn() }];

  it('a sub-card lists items with Edit, and Add reads Close while adding', () => {
    const onAdd = vi.fn();
    const { rerender } = render(<SubCard title="Withdrawals in each scenario" addLabel="Add withdrawal" onAdd={onAdd} items={items} empty="None yet." />);
    const card = within(screen.getByRole('region', { name: 'Withdrawals in each scenario' }));
    expect(card.getAllByRole('listitem').map((li) => li.firstElementChild!.textContent)).toEqual(['Drawdown from 60']);
    fireEvent.click(card.getByRole('button', { name: 'Edit: Drawdown from 60' }));
    expect(items[0].onEdit).toHaveBeenCalled();
    fireEvent.click(card.getByRole('button', { name: 'Add withdrawal' }));
    expect(onAdd).toHaveBeenCalled();
    rerender(<SubCard title="Withdrawals in each scenario" addLabel="Add withdrawal" onAdd={onAdd} adding items={items} empty="None yet." form={<form aria-label="Add withdrawal" />} />);
    expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy();
    expect(screen.getByRole('form', { name: 'Add withdrawal' })).toBeTruthy();
  });

  it('shows the empty text when there are no items', () => {
    render(<SubCard title="Contributions" items={[]} empty="None yet." note="All the options are on the Contributions page." />);
    expect(screen.getByText('None yet.')).toBeTruthy();
    expect(screen.getByText('All the options are on the Contributions page.')).toBeTruthy();
  });

  it('scenario pills choose the scenario', () => {
    const onScenario = vi.fn();
    render(<SubCard title="Transfers in each scenario" scenarios={[{ id: 'b', name: 'Base' }, { id: 'r', name: 'Retire at 58' }]} scenarioId="b" onScenario={onScenario} items={[]} empty="None in Base." />);
    const pills = within(screen.getByRole('group', { name: 'Scenario' }));
    expect(pills.getByRole('button', { name: 'Base' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(pills.getByRole('button', { name: 'Retire at 58' }));
    expect(onScenario).toHaveBeenCalledWith('r');
  });
});

describe('form pieces for the pension and contribution panels (FAT-187)', () => {
  it('PercentInput shows % after the box', () => {
    render(<PercentInput id="p" aria-label="Charge" value="0.6" onChange={vi.fn()} />);
    expect(screen.getByLabelText('Charge').parentElement?.textContent).toContain('%');
  });

  it('ChoiceField labels its pills, with a hint, or the error instead', () => {
    const onChange = vi.fn();
    const { rerender } = render(<ChoiceField id="who" label="Whose pension" options={[{ value: 'a', label: 'Ann' }, { value: 'b', label: 'Bob' }]} value={null} onChange={onChange} hint="The member" />);
    expect(screen.getByText('Whose pension')).toBeTruthy();
    expect(screen.getByText('The member')).toBeTruthy();
    fireEvent.click(within(screen.getByRole('group', { name: 'Whose pension' })).getByRole('button', { name: 'Bob' }));
    expect(onChange).toHaveBeenCalledWith('b');
    rerender(<ChoiceField id="who" label="Whose pension" options={[{ value: 'a', label: 'Ann' }]} value={null} onChange={onChange} hint="The member" error="Choose whose pension it is" />);
    expect(screen.queryByText('The member')).toBeNull();
    expect(screen.getByRole('group', { name: 'Whose pension' }).getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText('Choose whose pension it is').id).toBe('who-error');
  });
});

describe('TypeTiles can grey a tile out (FAT-187)', () => {
  it('a disabled tile can’t be picked', () => {
    const onChange = vi.fn();
    render(<TypeTiles options={[{ value: 'dc', label: 'Defined contribution' }, { value: 'sp', label: 'State Pension', disabled: true }]} value={null} onChange={onChange} />);
    const tile = screen.getByRole('button', { name: /State Pension/ }) as HTMLButtonElement;
    expect(tile.disabled).toBe(true);
    fireEvent.click(tile);
    expect(onChange).not.toHaveBeenCalled();
  });
});
