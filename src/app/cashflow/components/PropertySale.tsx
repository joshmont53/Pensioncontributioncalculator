import { useState, type FormEvent } from 'react';
import { ScenarioEventSaveSchema, eventParams, type Person, type Property, type ScenarioEvent, type ScenarioEventSave } from '@calc/core/cashflow';
import { Button, ConfirmDialog, Field, InlineForm, Input, NativeSelect } from '../../kit';
import { toRepositoryError } from '../data/errors';
import { invalid } from '../formHelpers';
import { incomeYearChoices, parseMoney, parsePercent, percentInput } from '../incomes';
import { propertySaleSummary } from '../properties';
import { saleYearLabel } from './InvestmentSales';

interface Props {
  scenario: { id: string; name: string; caseId: string };
  property: Property;
  /** The case's first tax year, the first year a sale can be in. */
  caseStartTaxYear: number;
  /** The household, for the owners' ages beside each tax year. */
  people: Pick<Person, 'id' | 'firstName' | 'dateOfBirth'>[];
  /** This scenario's sale of the property, if any. */
  sale: ScenarioEvent | null;
  onSave: (id: string | null, values: ScenarioEventSave) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

/**
 * A property's sale in the open scenario (FAT-90), under its row in the Assets section: at most one, of the whole
 * property. The base scenario can have one too. A sale needs the purchase price, to work out the gain.
 */
export function PropertySale({ scenario, property, caseStartTaxYear, people, sale, onSave, onDelete }: Props) {
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const noPrice = property.purchasePrice == null;

  async function remove() {
    if (!sale) return;
    setError(null);
    try {
      await onDelete(sale.id);
    } catch (err) {
      setError(toRepositoryError(err).message);
    }
  }

  return (
    <div className="border-t border-line px-4 py-3 text-sm" role="group" aria-label={`Sale of ${property.name} in ${scenario.name}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium text-ink">Sale in {scenario.name}</span>
        {!sale && !editing && <Button type="button" size="sm" variant="secondary" disabled={noPrice} onClick={() => setEditing(true)}>Add sale</Button>}
      </div>
      {!sale && !editing && (
        <p className="mt-1 text-ink-muted">
          {noPrice ? 'To add a sale, first enter the purchase price on the property, so the gain can be worked out.' : 'Not sold: it’s kept throughout.'}
        </p>
      )}
      {sale && !editing && (
        <div className="flex flex-wrap items-center justify-between gap-2 py-1" aria-label={propertySaleSummary(sale)}>
          <span className="text-ink">{propertySaleSummary(sale)}</span>
          <span className="flex gap-2">
            <Button type="button" size="sm" variant="secondary" onClick={() => setEditing(true)} aria-label={`Edit the sale of ${property.name}`}>Edit</Button>
            <Button type="button" size="sm" variant="secondary" className="text-danger" onClick={() => setDeleting(true)} aria-label={`Delete the sale of ${property.name}`}>Delete</Button>
          </span>
        </div>
      )}
      {editing && <SaleForm scenario={scenario} property={property} caseStartTaxYear={caseStartTaxYear} people={people} event={sale} onSave={onSave} onDone={() => setEditing(false)} />}
      {error && <p role="alert" className="mt-2 text-danger">{error}</p>}
      <ConfirmDialog
        open={deleting}
        onOpenChange={(o) => !o && setDeleting(false)}
        title="Delete this sale?"
        description={sale ? `${propertySaleSummary(sale)}. It’s removed from ${scenario.name} only.` : ''}
        confirmLabel="Delete sale"
        onConfirm={remove}
      />
    </div>
  );
}

type Key = 'triggerValue' | 'price' | 'saleCostsRate';

function SaleForm({ scenario, property, caseStartTaxYear, people, event, onSave, onDone }: {
  scenario: Props['scenario']; property: Property; caseStartTaxYear: number; people: Props['people']; event: ScenarioEvent | null;
  onSave: Props['onSave']; onDone: () => void;
}) {
  const current = event ? eventParams(event) : null;
  const p = current?.ok && current.eventType === 'property_sale' ? current.params : null;
  const [year, setYear] = useState(String(event?.triggerValue ?? caseStartTaxYear));
  const [price, setPrice] = useState(p?.price == null ? '' : String(p.price));
  const [costs, setCosts] = useState(percentInput(p?.saleCostsRate ?? null));
  const [errors, setErrors] = useState<Partial<Record<Key, string>>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const owners = property.owners.map((o) => people.find((x) => x.id === o.personId)).filter((x) => x != null);
  const years = incomeYearChoices(caseStartTaxYear, [event?.triggerValue ?? null]);
  const values = {
    caseId: scenario.caseId, scenarioId: scenario.id, personId: null, eventType: 'property_sale', propertyId: property.id,
    triggerKind: 'tax_year', triggerValue: Number(year),
    params: { price: parseMoney(price) ?? null, saleCostsRate: parsePercent(costs) ?? null },
  } as ScenarioEventSave;

  async function submit(e: FormEvent) {
    e.preventDefault();
    const r = ScenarioEventSaveSchema.safeParse(values);
    const errs: Partial<Record<Key, string>> = {};
    if (!r.success) {
      for (const i of r.error.issues) {
        const k = String(i.path[0] === 'params' ? i.path[1] : i.path[0]) as Key;
        errs[k] ??= i.message;
      }
    }
    setErrors(errs);
    if (!r.success) return;
    setError(null);
    setSaving(true);
    try {
      await onSave(event?.id ?? null, values);
      onDone();
    } catch (err) {
      setError(toRepositoryError(err).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <InlineForm label={`${scenario.name}: sale of ${property.name}`} onSubmit={submit} onCancel={onDone} saving={saving} submitLabel={event ? 'Save sale' : 'Add sale'}>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field id="property-sale-year" label="Tax year" error={errors.triggerValue} hint="Sold at the start of the tax year. Ages are on 6 April.">
          <NativeSelect id="property-sale-year" value={year} onChange={(e) => setYear(e.target.value)} {...invalid('property-sale-year', errors.triggerValue)}>
            {years.map((y) => <option key={y} value={String(y)}>{saleYearLabel(y, owners)}</option>)}
          </NativeSelect>
        </Field>
        <Field id="property-sale-price" label="Price (£, optional)" error={errors.price} hint="Blank: its projected value then. A price is in that year’s money.">
          <Input id="property-sale-price" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} {...invalid('property-sale-price', errors.price)} />
        </Field>
        <Field id="property-sale-costs" label="Sale costs (% of the price, optional)" error={errors.saleCostsRate} hint="Agent and legal fees. Blank: the property sale costs setting.">
          <Input id="property-sale-costs" inputMode="decimal" value={costs} onChange={(e) => setCosts(e.target.value)} {...invalid('property-sale-costs', errors.saleCostsRate)} />
        </Field>
      </div>
      <p className="text-sm text-ink-muted">
        The whole property is sold. After the sale costs, the proceeds go to the owners’ cash reserves by their shares, and its rent stops. The gain is the proceeds less the purchase price, purchase costs and improvements, less private residence relief for the time it was the main home. Any mortgage isn’t repaid from the proceeds yet: mortgages come in Phase 4.
      </p>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </InlineForm>
  );
}
