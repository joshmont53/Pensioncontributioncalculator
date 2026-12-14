import { useMemo, useRef, useState } from 'react';
import type {
  AssumptionOverride, Bond, BondSave, CasePersonProfile, CashAccount, CashAccountSave, DcPension, IncomeWithDetails, Investment, InvestmentSave, OtherAssetSave, Person, PropertySave,
  Scenario, ScenarioEvent, ScenarioEventSave, SubscriptionLot, SubscriptionLotSave,
} from '@calc/core/cashflow';
import { Link } from 'react-router';
import { Badge, Button, InlineError, StepPage, type Step } from '../../kit';
import { cn } from '../../components/ui/utils';
import { checkRows, ELSEWHERE, PRODUCT_GROUPS, PRODUCTS, previewFor, previewTerms, STEP3_INTRO, type AssetValues, type Product } from '../addAsset';
import type { AssetKind, AssetRec } from '../assetList';
import { bondAllowanceTerms } from '../bonds';
import { AssetPlans } from '../components/AssetPlans';
import { BondForm, type BondPreset } from '../components/BondForm';
import { CashAccountForm, type CashAccountPreset } from '../components/CashAccountForm';
import { InvestmentForm, type InvestmentPreset } from '../components/InvestmentForm';
import { OtherAssetForm, type OtherAssetPreset } from '../components/OtherAssetForm';
import { PropertyForm, type PropertyPreset } from '../components/PropertyForm';
import { toRepositoryError } from '../data/errors';
import { useRepository } from '../data/RepositoryProvider';
import { ventureTerms } from '../investments';
import { riskTerms } from '../riskLevels';

type StepId = 'what' | 'details' | 'plans' | 'check';
const STEPS: Step<StepId>[] = [
  { id: 'what', label: 'What it is' }, { id: 'details', label: 'Details' }, { id: 'plans', label: 'In each scenario' }, { id: 'check', label: 'Check and save' },
];
const ORDER: StepId[] = STEPS.map((s) => s.id);
const FORM_ID = 'add-asset-form';
/** The product chip's group, as the board's. */
const CHIP: Record<string, string> = { Investments: 'Investments', 'Cash and savings': 'Cash', 'Investment bonds': 'Bonds', Property: 'Property', 'Other assets': 'Other' };
const PAID_IN_NOTE = 'Once it’s saved, add payments on Contributions.';

/** A plan made on step 3, held until the asset is saved. */
type Draft<T> = { id: string; values: T };

export interface AddAssetPageProps {
  caseId: string;
  clientId: string;
  clientName: string;
  caseName: string;
  valuationDate: string;
  caseStartTaxYear: number;
  /** Everyone in the household, archived included. */
  people: Person[];
  scenario: Scenario;
  scenarios: Scenario[];
  overrides: AssumptionOverride[];
  /** The clients' profiles: each one's attitude to risk (FAT-171). */
  profiles?: CasePersonProfile[];
  /** Every scenario's plans: transfer targets and names. */
  everyInvestment: Investment[];
  everyCashAccount: CashAccount[];
  everyBond: Bond[];
  everyDcPension: DcPension[];
  incomes: IncomeWithDetails[];
  /** The open scenario's assets today, for the preview. */
  current: { count: number; total: number };
  assetsPath: string;
  sectionPath: (key: 'pensions' | 'liabilities') => string;
  /** After "Save asset": open the asset on Assets, with `notice` if a plan didn't save. */
  onSaved: (assetId: string, notice: string | null) => void;
  /** From the Transfers page's "+ A new plan": the asset starts new in the scenario. */
  forTransfer?: boolean;
  reload: () => void;
}

const uuid = () => crypto.randomUUID();
/** Puts the asset's id where a draft names it. */
const withId = <T extends object>(values: T, draftId: string, id: string): T =>
  Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v === draftId ? id : v])) as T;
const META = { ownerId: '', createdAt: '', updatedAt: '' };

/**
 * The Add asset page (FAT-188, board AddAsset): pick the product, fill in its form, add what happens to it in each
 * scenario, then check and save. Nothing is saved before step 4: the plans on step 3 are held here and saved after
 * the asset, with its id. The step 2 form stays mounted, hidden, on steps 3 and 4, so going back keeps what was typed.
 */
export function AddAssetPage(props: AddAssetPageProps) {
  const { caseId, clientId, clientName, caseName, valuationDate, caseStartTaxYear, people, scenario, overrides, current } = props;
  const repo = useRepository();
  const [step, setStep] = useState<StepId>('what');
  const [product, setProduct] = useState<Product | null>(null);
  const [round, setRound] = useState(0);
  const [values, setValues] = useState<AssetValues | null>(null);
  const [live, setLive] = useState<Partial<AssetValues>>({});
  const [events, setEvents] = useState<Draft<ScenarioEventSave>[]>([]);
  const [lots, setLots] = useState<Draft<SubscriptionLotSave>[]>([]);
  // where step 2 goes once its form is checked: a ref, as the form's submit runs before a re-render
  const after = useRef<StepId>('plans');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draftId, setDraftId] = useState(uuid);

  const clients = people.filter((p) => p.isClient && !p.archivedAt && !p.dateOfDeath);
  const liveScenarios = useMemo(() => props.scenarios.filter((s) => !s.archivedAt).sort((a, b) => a.sortOrder - b.sortOrder), [props.scenarios]);
  const allowance = bondAllowanceTerms(caseStartTaxYear, overrides, caseId, scenario.id);
  const terms = previewTerms(caseStartTaxYear, overrides, caseId, scenario.id, allowance.rateText);
  const risk = riskTerms(caseStartTaxYear, overrides, caseId, scenario.id, props.profiles ?? []);
  const kind: AssetKind | null = product?.kind ?? null;

  function start(p: Product) {
    setProduct(p);
    setValues(null);
    setLive({});
    setEvents([]);
    setLots([]);
    setDraftId(uuid());
    setRound((n) => n + 1);
    setError(null);
    setStep('details');
  }
  function reset() {
    setProduct(null);
    setValues(null);
    setLive({});
    setEvents([]);
    setLots([]);
    setDraftId(uuid());
    setRound((n) => n + 1);
    setStep('what');
  }
  /** Leaving step 2 goes through the form: it checks the values, and stays put with its errors if they're wrong. */
  function go(to: StepId) {
    setError(null);
    if (step === 'details' && ORDER.indexOf(to) > ORDER.indexOf('details')) {
      after.current = to;
      (document.getElementById(FORM_ID) as HTMLFormElement | null)?.requestSubmit();
      return;
    }
    setStep(to);
  }
  const canVisit = (id: StepId) => id === 'what' || (id === 'details' ? product != null : values != null);

  // the record the plans on step 3 hang off, before it's saved
  const rec: AssetRec | null = values && kind ? ({ kind, record: { notes: null, scenarioId: null, ...values, id: draftId, ...META } } as unknown as AssetRec) : null;
  const draftEvents: ScenarioEvent[] = events.map((d) => ({
    personId: null, statePensionId: null, dbPensionId: null, dcPensionId: null, investmentId: null, propertyId: null, bondId: null, assetId: null, targetAssetId: null,
    triggerKind: null, triggerValue: null, sortOrder: 0, ...d.values, id: d.id, ...META,
  }) as ScenarioEvent);
  const draftLots: SubscriptionLot[] = lots.map((d) => ({ reliefRate: null, reliefAmount: null, claimTaxYear: null, ...d.values, id: d.id, ...META }) as SubscriptionLot);
  const keep = <T,>(set: (f: (xs: Draft<T>[]) => Draft<T>[]) => void) => ({
    save: async (id: string | null, v: T) => set((xs) => (id ? xs.map((x) => (x.id === id ? { id, values: v } : x)) : [...xs, { id: uuid(), values: v }])),
    remove: async (id: string) => set((xs) => xs.filter((x) => x.id !== id)),
  });
  const eventDrafts = keep<ScenarioEventSave>(setEvents);
  const lotDrafts = keep<SubscriptionLotSave>(setLots);

  async function saveAll(again: boolean) {
    if (!values || !kind) return;
    setSaving(true);
    setError(null);
    let id: string;
    try {
      const saved = kind === 'cash' ? await repo.cashAccounts.save(null, values as CashAccountSave)
        : kind === 'inv' ? await repo.investments.save(null, values as InvestmentSave)
          : kind === 'bond' ? await repo.bonds.save(null, values as BondSave)
            : kind === 'other' ? await repo.otherAssets.save(null, values as OtherAssetSave)
              : await repo.properties.save(null, values as PropertySave);
      id = saved.id;
    } catch (e) {
      setError(toRepositoryError(e).message);
      setSaving(false);
      return;
    }
    // the asset is saved: a plan that fails doesn't lose it
    const failed: string[] = [];
    for (const l of lots) {
      try { await repo.subscriptionLots.save(null, withId(l.values, draftId, id)); } catch (e) { failed.push(toRepositoryError(e).message); }
    }
    for (const ev of events) {
      try { await repo.scenarioEvents.save(null, withId(ev.values, draftId, id)); } catch (e) { failed.push(toRepositoryError(e).message); }
    }
    setSaving(false);
    props.reload();
    if (failed.length) {
      props.onSaved(id, `The asset is saved; ${failed.length} ${failed.length === 1 ? 'plan' : 'plans'} didn’t save: ${failed[0]}`);
      return;
    }
    if (again) reset();
    else props.onSaved(id, null);
  }

  // a plan for a transfer starts new in the scenario, at nil; not property, an other asset or a VCT, EIS or SEIS holding, which
  // nothing is transferred into
  const productPreset = (product?.preset ?? {}) as { wrapper?: string };
  const ventureProduct = productPreset.wrapper === 'vct' || productPreset.wrapper === 'eis' || productPreset.wrapper === 'seis';
  const preset = { ...productPreset, ...(props.forTransfer && kind !== 'prop' && kind !== 'other' && !ventureProduct ? { scenarioPlan: true } : {}) };
  const common = { formId: FORM_ID, caseId, clientId, valuationDate, people: clients, label: product ? `Add ${product.label}` : 'Add asset', onDone: () => setStep(after.current) };
  const capture = async (v: AssetValues) => { setValues(v); };
  const form = product && kind && (
    kind === 'cash' ? <CashAccountForm key={round} {...common} scenario={scenario} preset={preset as CashAccountPreset} onSave={capture} onChange={setLive} />
      : kind === 'inv' ? <InvestmentForm key={round} {...common} scenario={scenario} venture={ventureTerms(caseStartTaxYear, overrides, caseId, scenario.id)} risk={risk} preset={preset as InvestmentPreset} onSave={capture} onChange={setLive} />
        : kind === 'bond' ? <BondForm key={round} {...common} scenario={scenario} allowance={allowance} preset={preset as BondPreset} onSave={capture} onChange={setLive} />
          : kind === 'other' ? <OtherAssetForm key={round} {...common} preset={preset as OtherAssetPreset} onSave={capture} onChange={setLive} />
            : <PropertyForm key={round} {...common} preset={preset as PropertyPreset} onSave={capture} onChange={setLive} />
  );

  const shown = values ?? live;
  const pv = product && kind ? previewFor(product, kind, shown, people, terms, current, scenario.name) : null;
  const max = pv ? Math.max(1, ...pv.bars.map((b) => b.value)) : 1;
  const preview = pv ? (
    <>
      <div className="rounded-xl border border-line bg-surface p-3.5">
        <p className="text-xs text-ink-muted">{pv.kind}</p>
        <p className="mt-0.5 text-[15px] font-semibold text-ink">{pv.name}</p>
        <p className={cn('mt-1 text-xl font-semibold tabular-nums', pv.value === 'Not yet valued' ? 'text-danger' : 'text-ink')}>{pv.value}</p>
        <div className="mt-2 flex flex-wrap gap-1.5">{pv.tags.map((t) => <Badge key={t}>{t}</Badge>)}</div>
      </div>
      <h3 className="mt-4 text-[13px] font-semibold text-ink">Value if left alone</h3>
      <div role="img" aria-label={`Value from ${pv.bars[0].year} to ${pv.bars.at(-1)!.year}: ${pv.bars[0].tip.split(' · ')[1]} to ${pv.bars.at(-1)!.tip.split(' · ')[1]}`} className="mt-2 flex h-[110px] items-end gap-1">
        {pv.bars.map((b) => (
          <div key={b.year} title={b.tip} className="flex h-full flex-1 items-end">
            <span className="block w-full rounded-t-[3px] bg-[#00B894]" style={{ height: `${(b.value / max) * 100}%`, minHeight: b.value > 0 ? 2 : 0 }} />
          </div>
        ))}
      </div>
      <div className="mt-1 flex justify-between text-[11px] text-ink-muted tabular-nums">
        <span>{pv.bars[0].year}</span><span>{pv.bars[4].year}</span><span>{pv.bars[8].year}</span>
      </div>
      <p className="mt-2 text-xs text-ink-muted">{pv.note}</p>
      <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[13px] tabular-nums">
        {pv.facts.map((f) => <div key={f.l} className="contents"><dt className="text-ink-muted">{f.l}</dt><dd className="text-right text-ink">{f.v}</dd></div>)}
      </dl>
      <section aria-label="Where it will show" className="mt-4 border-t border-line pt-3">
        <h3 className="text-[13px] font-semibold text-ink">Where it will show</h3>
        <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[13px] text-ink-2">{pv.where.map((w) => <li key={w}>{w}</li>)}</ul>
      </section>
    </>
  ) : <p className="text-sm text-ink-muted">Pick what it is to see it here.</p>;

  const plans = rec && kind && (
    <>
      <p className="text-[13.5px] text-ink-2">{STEP3_INTRO[kind]}</p>
      <AssetPlans
        rec={rec} caseId={caseId} caseStartTaxYear={caseStartTaxYear} people={people} overrides={overrides} scenarios={liveScenarios} openScenarioId={scenario.id}
        events={draftEvents} subscriptionLots={draftLots} everyInvestment={props.everyInvestment} everyCashAccount={props.everyCashAccount} everyBond={props.everyBond}
        everyDcPension={props.everyDcPension} contributions={[]} incomes={[]} onSaveEvent={eventDrafts.save} onDeleteEvent={eventDrafts.remove}
        onSaveLot={lotDrafts.save} onDeleteLot={lotDrafts.remove} paidInNote={PAID_IN_NOTE}
      />
    </>
  );

  const planCount = events.length + lots.length;
  const check = values && kind && (
    <section aria-label="Check and save" className="rounded-2xl border border-line px-5 py-4">
      {checkRows(kind, values, people, { scenarioName: scenario.name, allowanceRateText: allowance.rateText }).map((g) => (
        <div key={g.title} className="border-b border-line-soft py-3 last:border-0">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-ink">{g.title}</h3>
            <button type="button" onClick={() => setStep('details')} aria-label={`Edit ${g.title}`} className="text-[13px] text-brand hover:underline">Edit</button>
          </div>
          <dl className="mt-1.5 grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] gap-x-4 gap-y-1 text-[13px] tabular-nums">
            {g.rows.map((r) => <div key={r.l} className="contents"><dt className="text-ink-muted">{r.l}</dt><dd className="text-ink">{r.v}</dd></div>)}
          </dl>
        </div>
      ))}
      <p className="pt-3 text-[13px] text-ink-2">
        {planCount ? `${planCount} ${planCount === 1 ? 'plan' : 'plans'} in scenarios` : 'No plans in scenarios yet: add them now or later from the record.'}
      </p>
    </section>
  );

  const i = ORDER.indexOf(step);
  return (
    <StepPage
      crumb={{ label: 'Assets', to: props.assetsPath }}
      title="Add an asset"
      description={`${clientName} · ${caseName}. Facts are the same in every scenario; step 3 is what happens to it in each one.`}
      steps={STEPS}
      current={step}
      onStep={go}
      canVisit={canVisit}
      onBack={i > 0 ? () => go(ORDER[i - 1]) : undefined}
      onNext={step === 'details' || step === 'plans' ? () => go(ORDER[i + 1]) : undefined}
      nextLabel={step === 'plans' ? 'Check and save' : 'Continue'}
      actions={step === 'check' ? (
        <>
          <Button onClick={() => saveAll(false)} disabled={saving}>{saving ? 'Saving…' : 'Save asset'}</Button>
          <Button variant="secondary" onClick={() => saveAll(true)} disabled={saving}>Save and add another</Button>
        </>
      ) : undefined}
      preview={preview}
    >
      {error && <InlineError className="mb-4">{error}</InlineError>}
      {step === 'what' && (
        <div>
          {PRODUCT_GROUPS.map((g) => (
            <section key={g} aria-label={g} className="mb-5">
              <h2 className="mb-2 text-xs font-semibold uppercase tracking-[0.06em] text-ink-3">{g}</h2>
              <div className="grid grid-cols-2 gap-2 lg:grid-cols-3">
                {PRODUCTS.filter((p) => p.group === g).map((p) => (
                  <button
                    key={p.id} type="button" onClick={() => start(p)} disabled={p.kind == null} title={p.later}
                    aria-pressed={product?.id === p.id}
                    className={cn(
                      'rounded-lg border px-3 py-2.5 text-left outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-brand/30',
                      product?.id === p.id ? 'border-brand bg-brand-soft' : 'border-line bg-surface hover:border-ink-muted',
                      'disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-line',
                    )}
                  >
                    <span className="flex items-center gap-1.5 text-sm font-medium text-ink">{p.label}{p.badge && <Badge tone="brand">{p.badge}</Badge>}</span>
                    <span className="mt-0.5 block text-xs text-ink-muted">{p.desc}</span>
                  </button>
                ))}
              </div>
            </section>
          ))}
          <div className="flex flex-wrap gap-2.5">
            {ELSEWHERE.map((e) => (
              <Link key={e.label} to={props.sectionPath(e.section)} className="flex-[1_1_240px] rounded-[10px] border border-dashed border-line-strong px-3 py-2.5 text-ink hover:border-ink-muted">
                <span className="text-sm font-medium">{e.label} ↗</span>
                <span className="block text-[12.5px] text-ink-muted">{e.desc}</span>
              </Link>
            ))}
          </div>
        </div>
      )}
      {product && (
        <div hidden={step !== 'details'}>
          <div className="mb-2 flex items-center gap-2.5">
            <Badge tone="brand">{CHIP[product.group]} · {product.label}</Badge>
            <button type="button" onClick={() => setStep('what')} className="text-[13px] text-brand hover:underline">Change</button>
          </div>
          {form}
        </div>
      )}
      {step === 'plans' && plans}
      {step === 'check' && check}
    </StepPage>
  );
}
