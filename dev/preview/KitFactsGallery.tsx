import { useState } from 'react';
import {
  Badge, Button, Card, CardHeader, DataTable, Field, InlineForm, Input, MoreDetail, NativeSelect, PageHeader, RecordGroup, RecordPanel,
  RecordRow, ScenarioTabs, StepPage, Td, Th, Tr, TypeTiles, ViewSwitch,
} from '../../src/app/kit';
import { useViewPreference } from '../../src/app/cashflow/hooks/useViewPreference';

// FAT-184: the shared pieces of the restyled facts pages, with the sample
// data from the FAT-178 boards (FactIncome, AddAsset, Views).

const INCOMES = [
  { id: 'ann', title: 'Ann’s salary', who: 'Ann', group: 'Employment', amount: 45000, sub: 'Rises 3% a year until she retires in 2041.', tags: ['Earnings', 'PAYE'], from: 2026, to: 2041 },
  { id: 'bob', title: 'Bob’s salary', who: 'Bob', group: 'Employment', amount: 55000, sub: 'Rises 3% a year until he retires at 63, in 2041.', tags: ['Earnings', 'Salary sacrifice'], from: 2026, to: 2041 },
  { id: 'bsp', title: 'Bob’s State Pension', who: 'Bob', group: 'State Pension', amount: 12000, sub: 'From 2045, rises with the triple lock.', tags: ['Pension'], from: 2045, to: 2070 },
  { id: 'asp', title: 'Ann’s State Pension', who: 'Ann', group: 'State Pension', amount: 12000, sub: 'From 2048, rises with the triple lock.', tags: ['Pension'], from: 2048, to: 2070 },
];
const GROUPS = ['Employment', 'State Pension'];
const pounds = (n: number) => `£${n.toLocaleString('en-GB')}`;
const SPAN = { from: 2026, to: 2070 };

const TYPES = [
  { value: 'employment', label: 'Employment', description: 'A salary or wages', group: 'Earnings' },
  { value: 'self', label: 'Self-employment', description: 'Profits from a business', group: 'Earnings' },
  { value: 'rental', label: 'Rental', description: 'Rent from a property', group: 'Other income' },
  { value: 'other', label: 'Other', description: 'Anything else', group: 'Other income' },
] as const;
type IncomeType = (typeof TYPES)[number]['value'];

const SCENARIOS = [{ id: 'base', name: 'Base' }, { id: 'r60', name: 'Retire at 60' }];

const STEPS = [
  { id: 'what', label: 'What it is' }, { id: 'details', label: 'Details' },
  { id: 'scenarios', label: 'In each scenario' }, { id: 'check', label: 'Check and save' },
] as const;
type StepId = (typeof STEPS)[number]['id'];

export function KitFactsGallery() {
  // Remembered through the preview's stand-in repository, for this session.
  const [view, setView] = useViewPreference('kit.income', ['cards', 'table', 'visual'], 'cards');
  const [selected, setSelected] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [type, setType] = useState<IncomeType | null>(null);
  const [scenario, setScenario] = useState('base');
  const [inline, setInline] = useState(false);
  const [step, setStep] = useState<StepId>('what');
  const stepIndex = STEPS.findIndex((s) => s.id === step);
  const record = INCOMES.find((i) => i.id === selected);
  const close = () => { setSelected(null); setAdding(false); setType(null); setInline(false); };

  return (
    <div className="mt-10 grid gap-6">
      <h2 className="text-xl font-semibold tracking-[-0.01em]">Facts pages (FAT-184)</h2>

      <Card className="p-6">
        <PageHeader
          title="Income"
          description="Earnings, pensions in payment and other income. Click a record to edit it."
          actions={<>
            <Button variant="secondary">Import from a fact-find</Button>
            <Button onClick={() => setAdding(true)}>Add income</Button>
            <ViewSwitch label="Income view" value={view} onChange={setView} />
          </>}
        />
        {view === 'cards' && GROUPS.map((g) => {
          const items = INCOMES.filter((i) => i.group === g);
          return (
            <RecordGroup key={g} title={g} total={`${pounds(items.reduce((t, i) => t + i.amount, 0))} a year`}>
              {items.map((i) => <RecordRow key={i.id} title={i.title} sub={i.sub} tags={i.tags} value={`${pounds(i.amount)} a year`} selected={selected === i.id} onSelect={() => setSelected(i.id)} />)}
            </RecordGroup>
          );
        })}
        {view === 'table' && (
          <DataTable>
            <thead><tr><Th>Income</Th><Th>Who</Th><Th num>A year</Th><Th>From</Th><Th>To</Th></tr></thead>
            <tbody>
              {INCOMES.map((i) => <Tr key={i.id} selected={selected === i.id}><Td><button type="button" className="text-left hover:text-brand" onClick={() => setSelected(i.id)}>{i.title}</button></Td><Td>{i.who}</Td><Td num>{pounds(i.amount)}</Td><Td>{i.from}</Td><Td>{i.to}</Td></Tr>)}
            </tbody>
          </DataTable>
        )}
        {view === 'visual' && (
          <div role="img" aria-label="When each income is paid: salaries to 2041, State Pensions from 2045 and 2048" className="relative h-28">
            {INCOMES.map((i, n) => (
              <div
                key={i.id}
                className={`absolute h-5 overflow-hidden rounded px-2 text-xs leading-5 whitespace-nowrap ${i.group === 'Employment' ? 'bg-brand text-white' : 'bg-brand-soft text-brand'}`}
                style={{ left: `${((i.from - SPAN.from) / (SPAN.to - SPAN.from)) * 100}%`, width: `${((i.to - i.from) / (SPAN.to - SPAN.from)) * 100}%`, top: n * 24 }}
              >{i.title}</div>
            ))}
          </div>
        )}
      </Card>

      <Card className="p-6">
        <CardHeader title="Four-step add page" description="StepPage with a live preview. Steps after the current one open once the step before is done." />
        <div className="mt-4 rounded-xl border border-line p-6">
          <StepPage
            crumb={{ label: 'Assets', to: '/kit' }}
            title="Add an asset"
            steps={[...STEPS]}
            current={step}
            onStep={setStep}
            canVisit={(id) => STEPS.findIndex((s) => s.id === id) <= stepIndex}
            onBack={stepIndex > 0 ? () => setStep(STEPS[stepIndex - 1].id) : undefined}
            onNext={() => setStep(STEPS[Math.min(stepIndex + 1, STEPS.length - 1)].id)}
            nextLabel={step === 'check' ? 'Save asset' : 'Next'}
            preview={<div className="space-y-1 text-sm"><p className="font-medium">Ann’s Stocks and shares ISA</p><p className="tabular-nums">£20,000 today</p><p className="text-ink-muted">Grows at the medium-risk rate. In every scenario.</p></div>}
          >
            <p className="text-sm text-ink-muted">Step {stepIndex + 1}: {STEPS[stepIndex].label}. The form for this step goes here.</p>
          </StepPage>
        </div>
      </Card>

      <RecordPanel
        open={adding || !!record}
        onOpenChange={(o) => { if (!o) close(); }}
        kicker="Income"
        title={record ? record.title : 'Add income'}
        typeLabel={record ? record.group : undefined}
        saveLabel={record ? 'Save changes' : 'Add income'}
        onSave={close}
        onArchive={record ? close : undefined}
        onDelete={record ? close : undefined}
      >
        {adding && <TypeTiles options={[...TYPES]} value={type} onChange={setType} />}
        {(record || type) && (
          <div className="space-y-4">
            <Field id="k-amount" label="Amount a year"><Input id="k-amount" defaultValue={record ? record.amount.toLocaleString('en-GB') : ''} /></Field>
            <Field id="k-rise" label="Rises with"><NativeSelect id="k-rise"><option>Salary growth</option><option>Inflation (CPI)</option></NativeSelect></Field>
            <MoreDetail>
              <Field id="k-sacrifice" label="Salary sacrifice a year"><Input id="k-sacrifice" defaultValue="3,000" /></Field>
            </MoreDetail>
          </div>
        )}
        {record && (
          <ScenarioTabs
            title="Changes in each scenario"
            note="Facts are the same in every scenario. What changes in a scenario sits here."
            scenarios={SCENARIOS}
            value={scenario}
            onChange={setScenario}
            addLabel="Add a change"
            onAdd={() => setInline(true)}
          >
            {scenario === 'r60'
              ? <p className="flex items-center justify-between text-sm"><span>Stops in 2038, when Ann retires at 60</span><Badge tone="outline">Edit</Badge></p>
              : <p className="text-sm text-ink-muted">No changes in Base.</p>}
            {inline && (
              <InlineForm label="Add a change" submitLabel="Save" onSubmit={(e) => { e.preventDefault(); setInline(false); }} onCancel={() => setInline(false)}>
                <Field id="k-stop" label="Stops in"><Input id="k-stop" defaultValue="2038" /></Field>
              </InlineForm>
            )}
          </ScenarioTabs>
        )}
      </RecordPanel>
    </div>
  );
}
