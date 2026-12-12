import { useState, type FormEvent } from 'react';
import { ScenarioEventSaveSchema, eventParams, type Person, type Property, type ScenarioEvent, type ScenarioEventSave } from '@calc/core/cashflow';
import { ConfirmDialog, Field, NativeSelect, SubCard, SubForm } from '../../kit';
import { toRepositoryError } from '../data/errors';
import { invalid } from '../formHelpers';
import { incomeYearChoices, parseMoney, parsePercent, percentInput } from '../incomes';
import { propertySaleFor, propertySaleSummary } from '../properties';
import { saleYearLabel } from './InvestmentSales';
import { PanelInput } from './panelFields';

type ScenarioRef = { id: string; name: string; caseId: string };

interface Props {
  /** The case's scenarios. */
  scenarios: ScenarioRef[];
  /** The scenario shown first: the open one. */
  scenarioId: string;
  property: Property;
  /** The case's first tax year, the first year a sale can be in. */
  caseStartTaxYear: number;
  /** The household, for the owners' ages beside each tax year. */
  people: Pick<Person, 'id' | 'firstName' | 'dateOfBirth'>[];
  /** The case's scenario events: each scenario's sale of the property is picked out. */
  events: readonly ScenarioEvent[];
  onSave: (id: string | null, values: ScenarioEventSave) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

/**
 * A property's sale in each scenario (FAT-90; a sub-card as the FactAssets board from FAT-188): at most one per
 * scenario, of the whole property; Base can have one too. A sale needs the purchase price, to work out the gain.
 */
export function PropertySale({ scenarios, scenarioId, property, caseStartTaxYear, people, events, onSave, onDelete }: Props) {
  const [sel, setSel] = useState(scenarios.some((s) => s.id === scenarioId) ? scenarioId : scenarios[0]?.id ?? '');
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scenario = scenarios.find((s) => s.id === sel);
  if (!scenario) return null;
  const sale = propertySaleFor(events, scenario.id, property.id);
  const noPrice = property.purchasePrice == null;

  async function remove() {
    if (!sale) return;
    setError(null);
    try {
      await onDelete(sale.id);
      setEditing(false);
    } catch (err) {
      setError(toRepositoryError(err).message);
    }
  }

  return (
    <SubCard
      title="Sale in each scenario"
      addLabel="Add sale"
      adding={editing}
      addDisabled={(!editing && sale != null) || noPrice}
      onAdd={() => setEditing(!editing)}
      scenarios={scenarios}
      scenarioId={sel}
      onScenario={(id) => { setSel(id); setEditing(false); setError(null); }}
      items={sale ? [{ key: sale.id, text: propertySaleSummary(sale), editLabel: `Edit the sale of ${property.name}`, onEdit: () => setEditing(true) }] : []}
      empty={noPrice ? 'To add a sale, first enter the purchase price on the property, so the gain can be worked out.' : `Not sold in ${scenario.name}: it’s kept throughout.`}
      form={editing && (
        <SaleForm
          key={`${sel}:${sale?.id ?? 'new'}`} scenario={scenario} property={property} caseStartTaxYear={caseStartTaxYear} people={people} event={sale}
          onSave={onSave} onDone={() => setEditing(false)} onDelete={sale ? () => setDeleting(true) : undefined}
        />
      )}
    >
      {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
      <ConfirmDialog
        open={deleting}
        onOpenChange={(o) => !o && setDeleting(false)}
        title="Delete this sale?"
        description={sale ? `${propertySaleSummary(sale)}. It’s removed from ${scenario.name} only.` : ''}
        confirmLabel="Delete sale"
        onConfirm={remove}
      />
    </SubCard>
  );
}

type Key = 'triggerValue' | 'price' | 'saleCostsRate';

function SaleForm({ scenario, property, caseStartTaxYear, people, event, onSave, onDone, onDelete }: {
  scenario: ScenarioRef; property: Property; caseStartTaxYear: number; people: Props['people']; event: ScenarioEvent | null;
  onSave: Props['onSave']; onDone: () => void; onDelete?: () => void;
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
    <SubForm label={`${scenario.name}: sale of ${property.name}`} onSubmit={submit} onCancel={onDone} saving={saving} onDelete={onDelete}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="property-sale-year" label="Tax year" error={errors.triggerValue} hint="Sold at the start of the tax year. Ages are on 6 April.">
          <NativeSelect id="property-sale-year" value={year} onChange={(e) => setYear(e.target.value)} {...invalid('property-sale-year', errors.triggerValue)}>
            {years.map((y) => <option key={y} value={String(y)}>{saleYearLabel(y, owners)}</option>)}
          </NativeSelect>
        </Field>
        <PanelInput id="property-sale-price" label="Price" kind="money" optional value={price} onChange={setPrice} error={errors.price} placeholder="Its projected value" hint="Blank: its projected value then. A price is in that year’s money." />
        <PanelInput id="property-sale-costs" label="Sale costs" kind="pct" optional value={costs} onChange={setCosts} error={errors.saleCostsRate} hint="Of the price: agent and legal fees. Blank: the property sale costs setting." />
      </div>
      <p className="text-[12.5px] leading-snug text-ink-muted">
        The whole property is sold. After the sale costs, the proceeds go to the owners’ cash reserves by their shares, and its rent stops. The gain is the proceeds less the purchase price, purchase costs and improvements, less private residence relief for the time it was the main home. A mortgage on it is repaid at the sale, unless the scenario moves it with the home (on Liabilities).
      </p>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </SubForm>
  );
}
