import { useState } from 'react';
import { INVESTMENT_WRAPPER_LABELS, isVentureWrapper } from '@calc/core/cashflow';
import type { AssumptionOverride, Bond, DcPension, BondSave, CasePersonProfile, CashAccount, CashAccountSave, IncomeWithDetails, Investment, InvestmentSave, SubscriptionLot, SubscriptionLotSave, Person, Property, PropertySave, Scenario, ScenarioEvent, ScenarioEventSave, Section24BroughtForwardSet, CapitalLossesBroughtForwardSet } from '@calc/core/cashflow';
import { Badge, Button, ConfirmDialog, InlineError } from '../../kit';
import { newInText } from '../scenarios';
import { cashAccountSummary } from '../cashAccounts';
import { CashAccountForm } from '../components/CashAccountForm';
import { PropertyForm } from '../components/PropertyForm';
import { InvestmentForm } from '../components/InvestmentForm';
import { InvestmentSales } from '../components/InvestmentSales';
import { PlanTransfers } from '../components/PlanTransfers';
import { bondTransferTargets, investmentTransferTargets, planWrapper, transfersFor } from '../transfers';
import { NewSubscriptions } from '../components/NewSubscriptions';
import { SubscriptionLots } from '../components/SubscriptionLots';
import { BondForm } from '../components/BondForm';
import { BondWithdrawals } from '../components/BondWithdrawals';
import { BOND_WRAPPER_LABELS, bondAllowanceTerms, bondSummary, withdrawalsFor } from '../bonds';
import { PropertySale } from '../components/PropertySale';
import { investmentSummary, lisaTerms, lotsFor, salesFor, subscriptionsFor, ventureTerms } from '../investments';
import { BroughtForwardForm } from '../components/BroughtForwardForm';
import { formatMoney } from '../../format';
import { propertySaleFor, propertySummary } from '../properties';
import { toRepositoryError } from '../data/errors';
import { useRepository } from '../data/RepositoryProvider';

interface Props {
  caseId: string;
  clientId: string;
  valuationDate: string;
  /** Everyone in the household, archived included (a record may name someone since archived). */
  people: Person[];
  cashAccounts: CashAccount[];
  /** Properties (FAT-78), and the case's incomes (to show each property's rent). */
  properties?: Property[];
  incomes?: IncomeWithDetails[];
  /** The case's profiles, for Section 24 finance costs brought forward (FAT-80). */
  profiles?: CasePersonProfile[];
  /** General investment accounts (FAT-89), and the open scenario and the case's events, for each one's sales. */
  investments?: Investment[];
  /** VCT, EIS and SEIS holdings' existing subscriptions (FAT-98). */
  subscriptionLots?: SubscriptionLot[];
  /** Investment bonds (FAT-93), with their withdrawals in the open scenario. */
  bonds?: Bond[];
  /** DC pensions, the targets of a Bed and SIPP from a GIA (FAT-177). */
  dcPensions?: DcPension[];
  /** The settings' overrides, for the bond allowance's terms (FAT-93). */
  overrides?: AssumptionOverride[];
  scenario?: Scenario | null;
  events?: ScenarioEvent[];
  /** The case's first tax year, the default first year of a sale. */
  caseStartTaxYear?: number;
  reload: () => void;
}

/**
 * The Assets section: cash accounts (FAT-73), property (FAT-78), general investment accounts (FAT-89) and investment
 * bonds (FAT-93), each owned by one client or jointly; pension pots are under Pensions. ISAs and other investments
 * arrive in Phase 5.
 */
export function AssetsPanel({
  caseId, clientId, valuationDate, people, cashAccounts, properties = [], incomes = [], profiles = [], investments = [], subscriptionLots = [], bonds = [], dcPensions = [], overrides = [], scenario = null, events = [],
  caseStartTaxYear = Number(valuationDate.slice(0, 4)), reload,
}: Props) {
  const repo = useRepository();
  const [open, setOpen] = useState<string | 'new-cash' | 'new-property' | 'new-investment' | 'new-bond' | 's24' | 'cgt-bf' | null>(null);
  const [deleting, setDeleting] = useState<CashAccount | null>(null);
  const [deletingProperty, setDeletingProperty] = useState<Property | null>(null);
  const [deletingInvestment, setDeletingInvestment] = useState<Investment | null>(null);
  const [deletingBond, setDeletingBond] = useState<Bond | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const clients = people.filter((p) => p.isClient && !p.archivedAt && !p.dateOfDeath);

  async function save(id: string | null, values: CashAccountSave) {
    await repo.cashAccounts.save(id, values);
    reload();
  }
  async function saveProperty(id: string | null, values: PropertySave) {
    await repo.properties.save(id, values);
    reload();
  }
  async function removeProperty(p: Property) {
    setActionError(null);
    try {
      await repo.properties.delete(p.id);
      setOpen(null);
      reload();
    } catch (e) {
      setActionError(toRepositoryError(e).message);
    }
  }
  async function saveInvestment(id: string | null, values: InvestmentSave) {
    await repo.investments.save(id, values);
    reload();
  }
  async function removeInvestment(i: Investment) {
    setActionError(null);
    try {
      await repo.investments.delete(i.id);
      setOpen(null);
      reload();
    } catch (e) {
      setActionError(toRepositoryError(e).message);
    }
  }
  // the bond withdrawal allowance in the first tax year, from the settings with this case's and scenario's overrides
  const allowance = bondAllowanceTerms(caseStartTaxYear, overrides, caseId, scenario?.id);
  async function saveBond(id: string | null, values: BondSave) {
    await repo.bonds.save(id, values);
    reload();
  }
  async function removeBond(b: Bond) {
    setActionError(null);
    try {
      await repo.bonds.delete(b.id);
      setOpen(null);
      reload();
    } catch (e) {
      setActionError(toRepositoryError(e).message);
    }
  }
  // the VCT, EIS and SEIS terms in the first tax year (FAT-98), from the settings with the overrides
  const venture = ventureTerms(caseStartTaxYear, overrides, caseId, scenario?.id);
  async function saveLot(id: string | null, values: SubscriptionLotSave) {
    await repo.subscriptionLots.save(id, values);
    reload();
  }
  async function deleteLot(id: string) {
    await repo.subscriptionLots.delete(id);
    reload();
  }
  // FAT-174/175: a plan's transfers out in the open scenario, into the ISAs, GIAs, cash accounts and bonds the move is allowed to
  const summaryPlans = [
    ...[...investments, ...cashAccounts].map((p) => ({ id: p.id, name: p.name, wrapper: planWrapper(p) })),
    ...bonds.map((b) => ({ id: b.id, name: b.name })),
    ...dcPensions.map((d) => ({ id: d.id, provider: d.provider, wrapper: 'pension' as const })),
  ];
  const planTransfers = (p: Investment | CashAccount | Bond) => scenario && (
    <PlanTransfers
      scenario={scenario}
      source={{ id: p.id, name: p.name, personId: p.owners.length === 1 ? p.owners[0].personId : null }}
      targets={'premiums' in p ? bondTransferTargets(p, bonds, people, scenario.name) : investmentTransferTargets(p, investments, cashAccounts, scenario.name, dcPensions.filter((d) => d.scenarioId == null || d.scenarioId === scenario.id))}
      caseStartTaxYear={caseStartTaxYear}
      holders={people.filter((h) => p.owners.some((o) => o.personId === h.id))}
      transfers={transfersFor(events, scenario.id, p.id)}
      summaryPlans={summaryPlans}
      noTargets={'premiums' in p
        ? 'None. To move it, add a bond for them first (new in this scenario), or one for the other client to assign it to.'
        : 'None. To transfer it, add an ISA or account for them first (it can be new in this scenario).'}
      onSave={saveSale}
      onDelete={deleteSale}
    />
  );

  async function saveSale(id: string | null, values: ScenarioEventSave) {
    await repo.scenarioEvents.save(id, values);
    reload();
  }
  async function deleteSale(id: string) {
    await repo.scenarioEvents.delete(id);
    reload();
  }
  const rentsOf = (p: Property) => incomes.filter((i) => i.rental?.propertyAssetId === p.id);
  async function saveBroughtForward(values: Section24BroughtForwardSet) {
    await repo.profiles.setSection24BroughtForward(values);
    reload();
  }
  const broughtForward = clients.map((c) => ({ c, amount: profiles.find((p) => p.personId === c.id)?.section24FinanceCostsBf ?? 0 }));
  async function saveLossesBroughtForward(values: CapitalLossesBroughtForwardSet) {
    await repo.profiles.setCapitalLossesBroughtForward(values);
    reload();
  }
  const lossesBroughtForward = clients.map((c) => ({ c, amount: profiles.find((p) => p.personId === c.id)?.capitalLossesBf ?? 0 }));

  async function remove(a: CashAccount) {
    setActionError(null);
    try {
      await repo.cashAccounts.delete(a.id);
      setOpen(null);
      reload();
    } catch (e) {
      setActionError(toRepositoryError(e).message);
    }
  }

  return (
    <div className="space-y-3">
      {clients.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={() => setOpen('new-cash')}>Add cash account</Button>
          <Button type="button" variant="secondary" onClick={() => setOpen('new-property')}>Add property</Button>
          <Button type="button" variant="secondary" onClick={() => setOpen('new-investment')}>Add investment account</Button>
          <Button type="button" variant="secondary" onClick={() => setOpen('new-bond')}>Add investment bond</Button>
        </div>
      ) : (
        <p className="text-sm text-ink-muted">Add the clients under People first; assets are owned by clients.</p>
      )}
      {actionError && <InlineError>{actionError}</InlineError>}

      {open === 'new-cash' && (
        <div className="rounded-xl border border-brand">
          <p className="px-4 pt-3 text-sm font-medium text-ink">New cash account</p>
          <CashAccountForm caseId={caseId} clientId={clientId} valuationDate={valuationDate} people={clients} scenario={scenario} label="Add cash account" onSave={(v) => save(null, v)} onDone={() => setOpen(null)} />
        </div>
      )}

      {open === 'new-property' && (
        <div className="rounded-xl border border-brand">
          <p className="px-4 pt-3 text-sm font-medium text-ink">New property</p>
          <PropertyForm caseId={caseId} clientId={clientId} valuationDate={valuationDate} people={clients} label="Add property" onSave={(v) => saveProperty(null, v)} onDone={() => setOpen(null)} />
        </div>
      )}

      {open === 'new-investment' && (
        <div className="rounded-xl border border-brand">
          <p className="px-4 pt-3 text-sm font-medium text-ink">New general investment account</p>
          <InvestmentForm caseId={caseId} clientId={clientId} valuationDate={valuationDate} people={clients} scenario={scenario} label="Add investment account" venture={venture} onSave={(v) => saveInvestment(null, v)} onDone={() => setOpen(null)} />
        </div>
      )}

      {open === 'new-bond' && (
        <div className="rounded-xl border border-brand">
          <p className="px-4 pt-3 text-sm font-medium text-ink">New investment bond</p>
          <BondForm caseId={caseId} clientId={clientId} valuationDate={valuationDate} people={clients} scenario={scenario} label="Add investment bond" allowance={allowance} onSave={(v) => saveBond(null, v)} onDone={() => setOpen(null)} />
        </div>
      )}

      {cashAccounts.length === 0 && properties.length === 0 && investments.length === 0 && bonds.length === 0 && open === null && clients.length > 0 && (
        <p className="text-sm text-ink-muted">No assets added yet. Add each current account, savings account and cash ISA, with its balance and interest rate; each property: the home, second homes and lets; each general investment account, with its base cost, stocks and shares ISA and Lifetime ISA; and each investment bond, with its premiums.</p>
      )}

      {investments.length > 0 && (
        <section aria-label="Investments" className="pt-2">
          <h3 className="mb-2 text-xs font-semibold tracking-wide text-ink-muted uppercase">Investments</h3>
          <ul className="space-y-2.5">
            {investments.map((i) => {
              const scheme = isVentureWrapper(i.wrapper) ? i.wrapper : null;
              const label = `${i.name} ${scheme ? INVESTMENT_WRAPPER_LABELS[scheme] : i.wrapper === 'lisa' ? 'Lifetime ISA' : i.wrapper === 'isa' ? 'ISA' : 'investment account'}`;
              const isOpen = open === i.id;
              const sales = scenario ? salesFor(events, scenario.id, i.id) : [];
              const lots = scheme ? lotsFor(subscriptionLots, i.id) : [];
              return (
                <li key={i.id} aria-label={label} className={`rounded-xl border ${isOpen ? 'border-brand' : 'border-line'}`}>
                  <button
                    type="button" aria-expanded={isOpen} aria-label={`${isOpen ? 'Close' : 'Edit'} ${label}`}
                    onClick={() => setOpen(isOpen ? null : i.id)}
                    className="flex w-full items-start justify-between gap-3 rounded-xl px-4 py-3 text-left text-sm"
                  >
                    <span className="min-w-0">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-ink">{i.name}</span>
                        <Badge tone="neutral">{scheme ? INVESTMENT_WRAPPER_LABELS[scheme] : i.wrapper === 'lisa' ? 'LISA' : i.wrapper === 'isa' ? 'ISA' : 'GIA'}</Badge>
                        {i.owners.length > 1 && <Badge tone="neutral">Joint</Badge>}
                        {i.scenarioId && scenario && <Badge tone="neutral">{newInText(scenario.name)}</Badge>}
                      </span>
                      <span className="mt-0.5 block text-ink-muted">{investmentSummary(i, people, lots)}</span>
                    </span>
                  </button>
                  {isOpen && (
                    <InvestmentForm
                      caseId={caseId} clientId={clientId} valuationDate={valuationDate} people={clients} record={i} scenario={scenario}
                      label={`Edit ${label}`} venture={venture} onSave={(v) => saveInvestment(i.id, v)} onDone={() => setOpen(null)}
                      extra={(
                        <Button type="button" size="sm" variant="secondary" className="text-danger" onClick={() => setDeletingInvestment(i)} aria-label={`Delete ${label}`}>
                          Delete
                        </Button>
                      )}
                    />
                  )}
                  {scheme && <SubscriptionLots caseId={caseId} investment={i} scheme={scheme} lots={lots} caseStartTaxYear={caseStartTaxYear} terms={venture} onSave={saveLot} onDelete={deleteLot} />}
                  {scheme && scenario && (
                    <NewSubscriptions
                      scenario={scenario} investment={i} scheme={scheme} caseStartTaxYear={caseStartTaxYear} people={people} subscriptions={subscriptionsFor(events, scenario.id, i.id)}
                      terms={venture} onSave={saveSale} onDelete={deleteSale}
                    />
                  )}
                  {scenario && <InvestmentSales scenario={scenario} investment={i} caseStartTaxYear={caseStartTaxYear} people={people} sales={sales} onSave={saveSale} onDelete={deleteSale} lisa={i.wrapper === 'lisa' ? lisaTerms(caseStartTaxYear, overrides, caseId, scenario.id) : undefined} />}
                  {!scheme && planTransfers(i)}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {bonds.length > 0 && (
        <section aria-label="Investment bonds" className="pt-2">
          <h3 className="mb-2 text-xs font-semibold tracking-wide text-ink-muted uppercase">Investment bonds</h3>
          <ul className="space-y-2.5">
            {bonds.map((b) => {
              const label = `${b.name} investment bond`;
              const isOpen = open === b.id;
              const withdrawals = scenario ? withdrawalsFor(events, scenario.id, b.id) : [];
              return (
                <li key={b.id} aria-label={label} className={`rounded-xl border ${isOpen ? 'border-brand' : 'border-line'}`}>
                  <button
                    type="button" aria-expanded={isOpen} aria-label={`${isOpen ? 'Close' : 'Edit'} ${label}`}
                    onClick={() => setOpen(isOpen ? null : b.id)}
                    className="flex w-full items-start justify-between gap-3 rounded-xl px-4 py-3 text-left text-sm"
                  >
                    <span className="min-w-0">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-ink">{b.name}</span>
                        <Badge tone="neutral">{BOND_WRAPPER_LABELS[b.wrapper]}</Badge>
                        {b.owners.length > 1 && <Badge tone="neutral">Joint</Badge>}
                        {b.scenarioId && scenario && <Badge tone="neutral">{newInText(scenario.name)}</Badge>}
                      </span>
                      <span className="mt-0.5 block text-ink-muted">{bondSummary(b, people)}</span>
                    </span>
                  </button>
                  {isOpen && (
                    <BondForm
                      caseId={caseId} clientId={clientId} valuationDate={valuationDate} people={clients} record={b} scenario={scenario}
                      label={`Edit ${label}`} allowance={allowance} onSave={(v) => saveBond(b.id, v)} onDone={() => setOpen(null)}
                      extra={(
                        <Button type="button" size="sm" variant="secondary" className="text-danger" onClick={() => setDeletingBond(b)} aria-label={`Delete ${label}`}>
                          Delete
                        </Button>
                      )}
                    />
                  )}
                  {scenario && <BondWithdrawals scenario={scenario} bond={b} caseStartTaxYear={caseStartTaxYear} people={people} withdrawals={withdrawals} allowance={allowance} onSave={saveSale} onDelete={deleteSale} />}
                  {planTransfers(b)}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {properties.length > 0 && (
        <section aria-label="Property" className="pt-2">
          <h3 className="mb-2 text-xs font-semibold tracking-wide text-ink-muted uppercase">Property</h3>
          <ul className="space-y-2.5">
            {properties.map((p) => {
              const label = `${p.name} property`;
              const isOpen = open === p.id;
              const rents = rentsOf(p);
              return (
                <li key={p.id} aria-label={label} className={`rounded-xl border ${isOpen ? 'border-brand' : 'border-line'}`}>
                  <button
                    type="button" aria-expanded={isOpen} aria-label={`${isOpen ? 'Close' : 'Edit'} ${label}`}
                    onClick={() => setOpen(isOpen ? null : p.id)}
                    className="flex w-full items-start justify-between gap-3 rounded-xl px-4 py-3 text-left text-sm"
                  >
                    <span className="min-w-0">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-ink">{p.name}</span>
                        {p.owners.length > 1 && <Badge tone="neutral">Joint</Badge>}
                        {rents.length > 0 && <Badge tone="neutral">Let</Badge>}
                      </span>
                      <span className="mt-0.5 block text-ink-muted">{propertySummary(p, people)}</span>
                      {rents.length > 0 && <span className="block text-ink-muted">Rental income under Income: {rents.map((r) => r.description ?? 'rent').join(', ')}</span>}
                    </span>
                  </button>
                  {isOpen && (
                    <PropertyForm
                      caseId={caseId} clientId={clientId} valuationDate={valuationDate} people={clients} record={p}
                      label={`Edit ${label}`} onSave={(v) => saveProperty(p.id, v)} onDone={() => setOpen(null)}
                      extra={(
                        <Button type="button" size="sm" variant="secondary" className="text-danger" onClick={() => setDeletingProperty(p)} aria-label={`Delete ${label}`}>
                          Delete
                        </Button>
                      )}
                    />
                  )}
                  {scenario && (
                    <PropertySale
                      scenario={scenario} property={p} caseStartTaxYear={caseStartTaxYear} people={people}
                      sale={propertySaleFor(events, scenario.id, p.id)} onSave={saveSale} onDelete={deleteSale}
                    />
                  )}
                </li>
              );
            })}
          </ul>
          <div className={`mt-2.5 rounded-xl border ${open === 's24' ? 'border-brand' : 'border-line'}`}>
            <button
              type="button" aria-expanded={open === 's24'} aria-label={`${open === 's24' ? 'Close' : 'Edit'} finance costs brought forward`}
              onClick={() => setOpen(open === 's24' ? null : 's24')}
              className="flex w-full items-start justify-between gap-3 rounded-xl px-4 py-3 text-left text-sm"
            >
              <span className="min-w-0">
                <span className="font-medium text-ink">Finance costs brought forward (Section 24)</span>
                <span className="mt-0.5 block text-ink-muted">
                  {broughtForward.map(({ c, amount }) => `${c.firstName} ${amount > 0 ? formatMoney(amount) : 'none'}`).join(' · ')}
                </span>
              </span>
            </button>
            {open === 's24' && (
              <BroughtForwardForm kind="section24" caseId={caseId} clientId={clientId} people={clients} profiles={profiles} onSave={saveBroughtForward} onDone={() => setOpen(null)} />
            )}
          </div>
        </section>
      )}

      {cashAccounts.length > 0 && (
        <section aria-label="Cash" className="pt-2">
          <h3 className="mb-2 text-xs font-semibold tracking-wide text-ink-muted uppercase">Cash</h3>
          <ul className="space-y-2.5">
            {cashAccounts.map((a) => {
              const label = `${a.name} cash account`;
              const isOpen = open === a.id;
              return (
                <li key={a.id} aria-label={label} className={`rounded-xl border ${isOpen ? 'border-brand' : 'border-line'}`}>
                  <button
                    type="button" aria-expanded={isOpen} aria-label={`${isOpen ? 'Close' : 'Edit'} ${label}`}
                    onClick={() => setOpen(isOpen ? null : a.id)}
                    className="flex w-full items-start justify-between gap-3 rounded-xl px-4 py-3 text-left text-sm"
                  >
                    <span className="min-w-0">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-ink">{a.name}</span>
                        {a.isCashIsa && <Badge tone="neutral">Cash ISA</Badge>}
                        {a.owners.length > 1 && <Badge tone="neutral">Joint</Badge>}
                        {a.scenarioId && scenario && <Badge tone="neutral">{newInText(scenario.name)}</Badge>}
                      </span>
                      <span className="mt-0.5 block text-ink-muted">{cashAccountSummary(a, people)}</span>
                    </span>
                  </button>
                  {isOpen && (
                    <CashAccountForm
                      caseId={caseId} clientId={clientId} valuationDate={valuationDate} people={clients} record={a} scenario={scenario}
                      label={`Edit ${label}`} onSave={(v) => save(a.id, v)} onDone={() => setOpen(null)}
                      extra={(
                        <Button type="button" size="sm" variant="secondary" className="text-danger" onClick={() => setDeleting(a)} aria-label={`Delete ${label}`}>
                          Delete
                        </Button>
                      )}
                    />
                  )}
                  {planTransfers(a)}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {(properties.length > 0 || investments.length > 0) && (
        <section aria-label="Capital gains" className="pt-2">
          <h3 className="mb-2 text-xs font-semibold tracking-wide text-ink-muted uppercase">Capital gains</h3>
          <div className={`rounded-xl border ${open === 'cgt-bf' ? 'border-brand' : 'border-line'}`}>
            <button
              type="button" aria-expanded={open === 'cgt-bf'} aria-label={`${open === 'cgt-bf' ? 'Close' : 'Edit'} capital losses brought forward`}
              onClick={() => setOpen(open === 'cgt-bf' ? null : 'cgt-bf')}
              className="flex w-full items-start justify-between gap-3 rounded-xl px-4 py-3 text-left text-sm"
            >
              <span className="min-w-0">
                <span className="font-medium text-ink">Capital losses brought forward</span>
                <span className="mt-0.5 block text-ink-muted">
                  {lossesBroughtForward.map(({ c, amount }) => `${c.firstName} ${amount > 0 ? formatMoney(amount) : 'none'}`).join(' · ')}
                </span>
              </span>
            </button>
            {open === 'cgt-bf' && (
              <BroughtForwardForm kind="capitalLosses" caseId={caseId} clientId={clientId} people={clients} profiles={profiles} onSave={saveLossesBroughtForward} onDone={() => setOpen(null)} />
            )}
          </div>
        </section>
      )}

      <p className="pt-3 text-sm text-ink-muted">
        Each account earns interest on its balance at the start of each tax year, at its own rate or the cash interest setting. The interest stays in the account, and each owner’s share is their savings income: taxed after their other income, with the starting rate for savings and the personal savings allowance, or tax-free in a cash ISA. Paying in and taking money out come in Phase 5. Pension pots are under Pensions.
      </p>
      <p className="text-sm text-ink-muted">
        Each property grows at its own rate or the property growth setting. Rent from it is added under Income and split between its owners by their shares. A sale belongs to the scenario: the purchase price, its costs and improvements are the base cost for capital gains tax, less private residence relief for the time it was the main home. Mortgages and inheritance tax come later.
      </p>
      <p className="text-sm text-ink-muted">
        Each general investment account grows at its own total return or the investment return setting, less its charges. Its yield is each owner’s dividend income, reinvested or paid out; reinvested income adds to the base cost. Sales belong to the scenario: each takes its share of the base cost, and each owner pays capital gains tax on their gains for the year, from their cash reserve. ISAs and Lifetime ISAs grow the same way, tax-free: no tax on the income and no gain on a sale. Payments into a Lifetime ISA are added under Contributions. Other investments come in Phase 5.
      </p>
      <p className="text-sm text-ink-muted">
        Each investment bond grows at its own rate or the investment return setting, less its charges, with no income to tax. Withdrawals belong to the scenario and are taken on 6 April: each premium builds up a {allowance.rateText} allowance a policy year for {allowance.years} years (the settings), and what isn’t used carries forward. Withdrawals over it, and surrenders, give chargeable event gains, taxed as the owners’ income with top-slicing relief. The owners are the lives assured: the bond ends on the last one’s death.
      </p>

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={`Delete the ${deleting?.name ?? ''} account?`}
        description="It is removed from this case and every scenario in it. Clones of the case keep their own copy."
        confirmLabel="Delete account"
        onConfirm={() => deleting && remove(deleting)}
      />
      <ConfirmDialog
        open={deletingInvestment !== null}
        onOpenChange={(o) => !o && setDeletingInvestment(null)}
        title={`Delete ${deletingInvestment?.name ?? 'the investment account'}?`}
        description={`It is removed from this case and every scenario in it${deletingInvestment && events.some((e) => e.investmentId === deletingInvestment.id) ? ', with its sales in every scenario' : ''}. Clones of the case keep their own copy.`}
        confirmLabel="Delete investment account"
        onConfirm={() => deletingInvestment && removeInvestment(deletingInvestment)}
      />
      <ConfirmDialog
        open={deletingBond !== null}
        onOpenChange={(o) => !o && setDeletingBond(null)}
        title={`Delete ${deletingBond?.name ?? 'the investment bond'}?`}
        description={`It is removed from this case and every scenario in it${deletingBond && events.some((e) => e.bondId === deletingBond.id) ? ', with its withdrawals in every scenario' : ''}. Clones of the case keep their own copy.`}
        confirmLabel="Delete investment bond"
        onConfirm={() => deletingBond && removeBond(deletingBond)}
      />
      <ConfirmDialog
        open={deletingProperty !== null}
        onOpenChange={(o) => !o && setDeletingProperty(null)}
        title={`Delete ${deletingProperty?.name ?? 'the property'}?`}
        description={deletingProperty && rentsOf(deletingProperty).length > 0
          ? 'It has rental income under Income, which must be deleted first.'
          : `It is removed from this case and every scenario in it${events.some((e) => e.propertyId === deletingProperty?.id) ? ', with its sales' : ''}. Clones of the case keep their own copy.`}
        confirmLabel="Delete property"
        onConfirm={() => deletingProperty && removeProperty(deletingProperty)}
      />
    </div>
  );
}
