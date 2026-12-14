import { useState, type FormEvent } from 'react';
import { ScenarioEventSaveSchema, eventParams, type OtherAsset, type Person, type ScenarioEvent, type ScenarioEventSave } from '@calc/core/cashflow';
import { ConfirmDialog, Field, NativeSelect, SubCard, SubForm } from '../../kit';
import { toRepositoryError } from '../data/errors';
import { invalid } from '../formHelpers';
import { incomeYearChoices, parseMoney, parsePercent, percentInput } from '../incomes';
import { assetSaleFor, assetSaleSummary } from '../otherAssets';
import { saleYearLabel } from './InvestmentSales';
import { PanelInput } from './panelFields';

type ScenarioRef = { id: string; name: string; caseId: string };

interface Props {
  /** The case's scenarios. */
  scenarios: ScenarioRef[];
  /** The scenario shown first: the open one. */
  scenarioId: string;
  asset: OtherAsset;
  /** The case's first tax year, the first year a sale can be in. */
  caseStartTaxYear: number;
  /** The household, for the owners' ages beside each tax year. */
  people: Pick<Person, 'id' | 'firstName' | 'dateOfBirth'>[];
  /** The case's scenario events: each scenario's sale of the asset is picked out. */
  events: readonly ScenarioEvent[];
  onSave: (id: string | null, values: ScenarioEventSave) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

/** Why a sale is or isn't taxed, by the asset (rulings, 13 December 2026). */
function cgtNote(a: Pick<OtherAsset, 'kind' | 'isWasting' | 'baseCost'>): string {
  if (a.kind === 'car') return 'A car is exempt from capital gains tax.';
  if (a.isWasting) return 'A wasting asset is exempt from capital gains tax.';
  const chattel = a.kind === 'art' ? ' Art and collectables have the chattels exemption: no tax at or below it, and the gain is capped above it.' : '';
  const cost = a.baseCost == null ? ' Enter the base cost on the asset to work out the gain.' : '';
  return `The gain is the proceeds less the base cost, taxed as a capital gain.${chattel}${cost}`;
}

/**
 * A business, car, art or other asset's sale in each scenario (FAT-107, board AddAsset "Sale in each scenario"): at
 * most one per scenario, of the whole asset. After the sale costs, the proceeds go to the owners' cash by their shares.
 */
export function OtherAssetSale({ scenarios, scenarioId, asset, caseStartTaxYear, people, events, onSave, onDelete }: Props) {
  const [sel, setSel] = useState(scenarios.some((s) => s.id === scenarioId) ? scenarioId : scenarios[0]?.id ?? '');
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scenario = scenarios.find((s) => s.id === sel);
  if (!scenario) return null;
  const sale = assetSaleFor(events, scenario.id, asset.id);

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
      note="New. Capital gains tax applies unless it is a wasting asset or a car."
      addLabel="Add sale"
      adding={editing}
      addDisabled={!editing && sale != null}
      onAdd={() => setEditing(!editing)}
      scenarios={scenarios}
      scenarioId={sel}
      onScenario={(id) => { setSel(id); setEditing(false); setError(null); }}
      items={sale ? [{ key: sale.id, text: assetSaleSummary(sale), editLabel: `Edit the sale of ${asset.name}`, onEdit: () => setEditing(true) }] : []}
      empty={`Not sold in ${scenario.name}: it’s held at its value.`}
      form={editing && (
        <SaleForm
          key={`${sel}:${sale?.id ?? 'new'}`} scenario={scenario} asset={asset} caseStartTaxYear={caseStartTaxYear} people={people} event={sale}
          onSave={onSave} onDone={() => setEditing(false)} onDelete={sale ? () => setDeleting(true) : undefined}
        />
      )}
    >
      {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
      <ConfirmDialog
        open={deleting}
        onOpenChange={(o) => !o && setDeleting(false)}
        title="Delete this sale?"
        description={sale ? `${assetSaleSummary(sale)}. It’s removed from ${scenario.name} only.` : ''}
        confirmLabel="Delete sale"
        onConfirm={remove}
      />
    </SubCard>
  );
}

type Key = 'triggerValue' | 'price' | 'saleCostsRate';

function SaleForm({ scenario, asset, caseStartTaxYear, people, event, onSave, onDone, onDelete }: {
  scenario: ScenarioRef; asset: OtherAsset; caseStartTaxYear: number; people: Props['people']; event: ScenarioEvent | null;
  onSave: Props['onSave']; onDone: () => void; onDelete?: () => void;
}) {
  const current = event ? eventParams(event) : null;
  const p = current?.ok && current.eventType === 'asset_sale' ? current.params : null;
  const [year, setYear] = useState(String(event?.triggerValue ?? caseStartTaxYear));
  const [price, setPrice] = useState(p?.price == null ? '' : String(p.price));
  const [costs, setCosts] = useState(percentInput(p?.saleCostsRate ?? null));
  const [errors, setErrors] = useState<Partial<Record<Key, string>>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const owners = asset.owners.map((o) => people.find((x) => x.id === o.personId)).filter((x) => x != null);
  const years = incomeYearChoices(caseStartTaxYear, [event?.triggerValue ?? null]);
  const values = {
    caseId: scenario.caseId, scenarioId: scenario.id, personId: null, eventType: 'asset_sale', assetId: asset.id,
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
    <SubForm label={`${scenario.name}: sale of ${asset.name}`} onSubmit={submit} onCancel={onDone} saving={saving} onDelete={onDelete}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="asset-sale-year" label="Tax year" error={errors.triggerValue} hint="Sold at the start of the tax year. Ages are on 6 April.">
          <NativeSelect id="asset-sale-year" value={year} onChange={(e) => setYear(e.target.value)} {...invalid('asset-sale-year', errors.triggerValue)}>
            {years.map((y) => <option key={y} value={String(y)}>{saleYearLabel(y, owners)}</option>)}
          </NativeSelect>
        </Field>
        <PanelInput id="asset-sale-price" label="Price" kind="money" optional value={price} onChange={setPrice} error={errors.price} placeholder="Its value then" hint="Blank: its value then. A price is in that year’s money." />
        <PanelInput id="asset-sale-costs" label="Sale costs" kind="pct" optional value={costs} onChange={setCosts} error={errors.saleCostsRate} hint="Of the price. Blank: none." />
      </div>
      <p className="text-[12.5px] leading-snug text-ink-muted">
        The whole asset is sold. After the sale costs, the proceeds go to the owners’ cash by their shares. {cgtNote(asset)}
      </p>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </SubForm>
  );
}
