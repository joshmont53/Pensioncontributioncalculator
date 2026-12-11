import { useState } from 'react';
import {
  Badge, Button, Card, CardHeader, ConfirmDialog, DataTable, EmptyState, ErrorState, Field, FormDialog, Input, KeyFigure, Label,
  LoadingState, NativeSelect, Notice, SegmentedControl, SlideOver, Switch, TabList, Td, Th, Tr, color,
} from '../../src/app/kit';
import { formatPounds } from '../../src/app/format';
import { KitFactsGallery } from './KitFactsGallery';

/** /kit in the preview: every shared component on one page, for review. */
export function KitGallery() {
  const [basis, setBasis] = useState<'nominal' | 'real'>('nominal');
  const [tab, setTab] = useState<'summary' | 'income'>('summary');
  const [dialog, setDialog] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [panel, setPanel] = useState(false);
  const swatches = Object.entries(color);
  return (
    <div className="min-h-full bg-surface px-8 py-10 font-app text-ink">
      <h1 className="text-2xl font-semibold tracking-[-0.02em]">Component library</h1>
      <p className="mb-8 text-sm text-ink-muted">FAT-150. Tokens from src/styles/theme.css; components from src/app/kit.</p>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="p-6 lg:col-span-2">
          <CardHeader title="Colour tokens" description="Text, surfaces, brand, status and chart series." />
          <div className="mt-4 grid grid-cols-4 gap-3 md:grid-cols-7">
            {swatches.map(([name, value]) => (
              <div key={name} className="text-xs">
                <div className="mb-1 h-10 rounded-lg border border-line" style={{ background: value }} />
                <p className="font-medium">{name}</p><p className="text-ink-muted">{value}</p>
              </div>
            ))}
          </div>
        </Card>

        <Card className="p-6">
          <CardHeader title="Buttons" />
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Button>Primary</Button><Button variant="secondary">Secondary</Button><Button variant="ghost">Ghost</Button>
            <Button variant="danger">Delete</Button><Button variant="link">Link</Button><Button size="sm">Small</Button><Button disabled>Disabled</Button>
          </div>
          <CardHeader className="mt-6" title="Badges" as="h3" />
          <div className="mt-3 flex flex-wrap gap-2">
            <Badge>Neutral</Badge><Badge tone="outline">Draft</Badge><Badge tone="brand">Client</Badge><Badge tone="solid">Base</Badge>
            <Badge tone="warn">Overridden</Badge><Badge tone="danger">Shortfall</Badge><Badge tone="info">Phase 3</Badge>
          </div>
        </Card>

        <Card className="p-6">
          <CardHeader title="Toggles and tabs" />
          <div className="mt-4 space-y-4">
            <SegmentedControl label="Money" value={basis} onChange={setBasis} options={[{ value: 'nominal', label: 'Money of each year' }, { value: 'real', label: 'Today’s money' }]} />
            <TabList label="Detail" value={tab} onChange={setTab} tabs={[{ id: 'summary', label: 'Summary' }, { id: 'income', label: 'Income & tax' }]} />
            <div className="flex items-center gap-2"><Switch id="g-archived" defaultChecked /><Label htmlFor="g-archived">Show archived</Label></div>
          </div>
        </Card>

        <Card className="p-6">
          <CardHeader title="Key figures" description="Values arrive formatted from src/app/format.ts." />
          <div className="mt-4 flex flex-wrap gap-8">
            <KeyFigure label="Income 2026/27" value={formatPounds(80000)} />
            <KeyFigure label="Tax and NI" value={formatPounds(16314)} />
            <KeyFigure label="Net income" value={formatPounds(63686)} detail="Money of each year" />
          </div>
        </Card>

        <Card className="p-6">
          <CardHeader title="Form fields" />
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <Field id="g-name" label="Name" hint="As it appears on letters"><Input id="g-name" defaultValue="Smith household" /></Field>
            <Field id="g-type" label="Income type"><NativeSelect id="g-type"><option>Employment</option></NativeSelect></Field>
            <Field id="g-amount" label="Amount" error="Enter a number"><Input id="g-amount" aria-invalid defaultValue="abc" /></Field>
          </div>
        </Card>

        <Card className="p-6 lg:col-span-2">
          <CardHeader title="Table" />
          <DataTable frameClassName="mt-4">
            <thead><tr><Th>Tax year</Th><Th>Ages</Th><Th num>Gross income</Th><Th num>Tax and NI</Th><Th num>Net income</Th></tr></thead>
            <tbody>
              <Tr><Td>2026/27</Td><Td>45 / 48</Td><Td num>£80,000</Td><Td num>£16,314</Td><Td num>£63,686</Td></Tr>
              <Tr selected><Td>2027/28</Td><Td>46 / 49</Td><Td num>£82,800</Td><Td num>£16,858</Td><Td num>£65,942</Td></Tr>
              <Tr><Td>2028/29</Td><Td>47 / 50</Td><Td num>£85,698</Td><Td num>£17,960</Td><Td num>£67,738</Td></Tr>
            </tbody>
          </DataTable>
        </Card>

        <div className="space-y-4">
          <LoadingState />
          <ErrorState title="The projection couldn’t be worked out" message="Network error. Check your connection." onRetry={() => {}} />
          <Notice title="Left out or assumed">Rental income needs a property, so it isn’t projected yet.</Notice>
        </div>
        <EmptyState title="No clients yet" action={<Button>Create your first client</Button>}>Create a client (household) to start a cash flow.</EmptyState>

        <Card className="p-6 lg:col-span-2">
          <CardHeader title="Dialogs and slide-over" description="Open each to review." />
          <div className="mt-4 flex gap-2">
            <Button variant="secondary" onClick={() => setDialog(true)}>Form dialog</Button>
            <Button variant="secondary" onClick={() => setConfirm(true)}>Confirm dialog</Button>
            <Button variant="secondary" onClick={() => setPanel(true)}>Slide-over</Button>
          </div>
        </Card>
      </div>

      <KitFactsGallery />

      <FormDialog open={dialog} onOpenChange={setDialog} title="New client" description="A household, e.g. “Mr & Mrs Smith”." onSubmit={(e) => { e.preventDefault(); setDialog(false); }} submitLabel="Create client">
        <Field id="d-name" label="Name"><Input id="d-name" /></Field>
      </FormDialog>
      <ConfirmDialog open={confirm} onOpenChange={setConfirm} title="Archive Ann Smith?" description="They can be restored later." confirmLabel="Archive" onConfirm={() => {}} />
      <SlideOver open={panel} onOpenChange={setPanel} title="Ann Smith" description="Salary · Acme Ltd" footer={<><Button variant="secondary" onClick={() => setPanel(false)}>Cancel</Button><Button>Save</Button></>}>
        <div className="space-y-4">
          <Field id="p-amount" label="Amount a year"><Input id="p-amount" defaultValue="60,000" /></Field>
          <Field id="p-rise" label="Rises with"><NativeSelect id="p-rise"><option>Salary growth</option></NativeSelect></Field>
        </div>
      </SlideOver>
    </div>
  );
}
