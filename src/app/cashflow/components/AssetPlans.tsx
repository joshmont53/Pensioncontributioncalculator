import { isVentureWrapper } from '@calc/core/cashflow';
import type {
  AssumptionOverride, Bond, CashAccount, Contribution, DcPension, IncomeWithDetails, Investment, Liability, Person, Scenario, ScenarioEvent, ScenarioEventSave,
  SubscriptionLot, SubscriptionLotSave,
} from '@calc/core/cashflow';
import { SubCard } from '../../kit';
import type { AssetRec } from '../assetList';
import { bondAllowanceTerms } from '../bonds';
import { contributionSummary } from '../contributions';
import { lisaTerms, lotsFor, subscriptionSummary, subscriptionsFor, ventureTerms } from '../investments';
import { bondTransferTargets, investmentTransferTargets, planWrapper, transfersFor } from '../transfers';
import { BondWithdrawals } from './BondWithdrawals';
import { InvestmentSales } from './InvestmentSales';
import { PaidIn } from './PaidIn';
import { paymentsIntoText } from '../accountPayments';
import { PlanTransfers } from './PlanTransfers';
import { OtherAssetSale } from './OtherAssetSale';
import { PropertySale } from './PropertySale';
import { SubscriptionLots } from './SubscriptionLots';

const TRANSFERS_NOTE = 'All of a scenario’s transfers are also on the Transfers page, with the other plans.';

export interface AssetPlansProps {
  rec: AssetRec;
  caseId: string;
  caseStartTaxYear: number;
  /** Everyone in the household, archived included. */
  people: Person[];
  overrides: AssumptionOverride[];
  /** The case's live scenarios, in order. */
  scenarios: Scenario[];
  /** The scenario whose pill is chosen first: the open one. */
  openScenarioId: string;
  /** Every scenario's events (on the Add asset page, the drafts). */
  events: ScenarioEvent[];
  subscriptionLots: SubscriptionLot[];
  /** Every scenario's plans: transfer targets and names. */
  everyInvestment: Investment[];
  everyCashAccount: CashAccount[];
  everyBond: Bond[];
  everyDcPension: DcPension[];
  contributions: Contribution[];
  incomes: IncomeWithDetails[];
  onSaveEvent: (id: string | null, values: ScenarioEventSave) => Promise<void>;
  onDeleteEvent: (id: string) => Promise<void>;
  onSaveLot: (id: string | null, values: SubscriptionLotSave) => Promise<void>;
  onDeleteLot: (id: string) => Promise<void>;
  /** Opens Contributions; without it (an asset not saved yet) "Paying in" says so in `paidInNote`. */
  onOpenContribution?: (to: { id: string } | { assetId: string }) => void;
  paidInNote?: string;
  /** Opens Income, where a property's rent is; without it the card has no link. */
  onOpenIncome?: () => void;
  /** The case's mortgages, loans and credit (FAT-101): a property's "Linked records" lists the mortgages on it (FAT-102). */
  liabilities?: Liability[];
  /** Opens a mortgage on Liabilities; without it a mortgage has no Edit. */
  onOpenLiability?: (id: string) => void;
}

/**
 * What hangs off an asset (FAT-188, boards FactAssets and AddAsset): sales, withdrawals, a property's or other asset's sale (FAT-107),
 * subscriptions, payments in, transfers and linked records, each in a sub-card with a pill for each scenario. A plan
 * new in a scenario has only that scenario's pill. The record panel and step 3 of the Add asset page share it.
 */
export function AssetPlans(p: AssetPlansProps) {
  const { rec: r, caseId, caseStartTaxYear, people, overrides, scenarios, openScenarioId: openId, events, onSaveEvent, onDeleteEvent } = p;
  const own = r.kind === 'prop' || r.kind === 'other' ? null : r.record.scenarioId;
  const where = own ? scenarios.filter((s) => s.id === own) : scenarios;
  const inScenario = <T extends { scenarioId: string | null }>(list: readonly T[], id: string) => list.filter((x) => x.scenarioId == null || x.scenarioId === id);
  const venture = ventureTerms(caseStartTaxYear, overrides, caseId, openId || null);
  const allowance = (scenarioId?: string) => bondAllowanceTerms(caseStartTaxYear, overrides, caseId, scenarioId);
  const summaryPlans = [
    ...[...p.everyInvestment, ...p.everyCashAccount].map((x) => ({ id: x.id, name: x.name, wrapper: planWrapper(x) })),
    ...p.everyBond.map((b) => ({ id: b.id, name: b.name })),
    ...p.everyDcPension.map((d) => ({ id: d.id, provider: d.provider, wrapper: 'pension' as const })),
  ];

  const transfers = (src: Investment | CashAccount | Bond) => {
    if (where.length === 0) return null;
    if (r.kind === 'inv' && isVentureWrapper(r.record.wrapper)) {
      return <SubCard title="Transfers in each scenario" note={`${TRANSFERS_NOTE} Nothing can be transferred out of a VCT, EIS or SEIS.`} items={[]} empty="None." />;
    }
    const bond = r.kind === 'bond';
    return (
      <PlanTransfers
        key={`t${src.id}`}
        scenarios={where}
        scenarioId={openId}
        title="Transfers in each scenario"
        note={bond ? TRANSFERS_NOTE : `${TRANSFERS_NOTE} Into an ISA, the owner must be one of this account’s owners.`}
        source={{ id: src.id, name: src.name, personId: src.owners.length === 1 ? src.owners[0].personId : null }}
        targetsIn={(s) => (r.kind === 'bond'
          ? bondTransferTargets(r.record, inScenario(p.everyBond, s.id), people, s.name)
          : investmentTransferTargets(src as Investment | CashAccount, inScenario(p.everyInvestment, s.id), inScenario(p.everyCashAccount, s.id), s.name, inScenario(p.everyDcPension, s.id)))}
        caseStartTaxYear={caseStartTaxYear}
        holders={people.filter((h) => src.owners.some((o) => o.personId === h.id))}
        transfersIn={(id) => transfersFor(events, id, src.id)}
        summaryPlans={summaryPlans}
        noTargets={bond
          ? 'None. To move it, add a bond for them first (new in this scenario), or one for the other client to assign it to.'
          : 'None. To transfer it, add an ISA or account for them first (it can be new in this scenario).'}
        onSave={onSaveEvent}
        onDelete={onDeleteEvent}
      />
    );
  };

  const open = p.onOpenContribution;
  /** Payments into an ISA, general or cash account, or top-ups of a bond (FAT-103), in a scenario. */
  const payingIn = (planId: string, extra: (scenarioId: string) => { key: string; id: string; text: string }[] = () => []) => (
    <PaidIn
      key={`p${planId}`} scenarios={where} scenarioId={openId}
      itemsIn={(id) => [...extra(id), ...paymentsIntoText(events, id, planId)]}
      onOpen={open ? (id) => open({ id }) : undefined}
      onAdd={open ? () => open({ assetId: planId }) : undefined}
      addNote={open ? undefined : p.paidInNote}
    />
  );

  if (r.kind === 'cash') {
    return (
      <>
        {where.length > 0 && payingIn(r.record.id)}
        {transfers(r.record)}
      </>
    );
  }

  if (r.kind === 'inv') {
    const i = r.record;
    const scheme = isVentureWrapper(i.wrapper) ? i.wrapper : null;
    const lisaPayments = p.contributions.filter((c) => c.assetId === i.id)
      .map((c) => ({ key: c.id, id: c.id, text: contributionSummary(c, p.incomes, caseStartTaxYear) }));
    return (
      <>
        {scheme && (
          <SubscriptionLots
            key={`l${i.id}`} caseId={caseId} investment={i} scheme={scheme} lots={lotsFor(p.subscriptionLots, i.id)} caseStartTaxYear={caseStartTaxYear} terms={venture}
            onSave={p.onSaveLot} onDelete={p.onDeleteLot}
          />
        )}
        {where.length > 0 && (
          <>
            <InvestmentSales
              key={`s${i.id}`} scenarios={where} scenarioId={openId} investment={i} caseStartTaxYear={caseStartTaxYear} people={people} events={events}
              onSave={onSaveEvent} onDelete={onDeleteEvent} lisa={i.wrapper === 'lisa' ? (id) => lisaTerms(caseStartTaxYear, overrides, caseId, id) : undefined}
            />
            {/* everything paid in: Lifetime ISA payments, VCT, EIS and SEIS subscriptions, and payments into an ISA or GIA (FAT-103) */}
            {payingIn(i.id, (id) => [...lisaPayments, ...subscriptionsFor(events, id, i.id).map((e) => ({ key: e.id, id: e.id, text: subscriptionSummary(e) }))])}
          </>
        )}
        {transfers(i)}
      </>
    );
  }

  if (r.kind === 'bond') {
    const b = r.record;
    return (
      <>
        {where.length > 0 && (
          <BondWithdrawals
            key={`w${b.id}`} scenarios={where} scenarioId={openId} bond={b} caseStartTaxYear={caseStartTaxYear} people={people} events={events} allowance={allowance}
            onSave={onSaveEvent} onDelete={onDeleteEvent}
          />
        )}
        {where.length > 0 && payingIn(b.id)}
        {transfers(b)}
      </>
    );
  }

  if (r.kind === 'other') {
    return where.length > 0 && (
      <OtherAssetSale key={`s${r.record.id}`} scenarios={where} scenarioId={openId} asset={r.record} caseStartTaxYear={caseStartTaxYear} people={people} events={events} onSave={onSaveEvent} onDelete={onDeleteEvent} />
    );
  }

  const prop = r.record;
  const rents = p.incomes.filter((i) => i.rental?.propertyAssetId === prop.id);
  const mortgages = (p.liabilities ?? []).filter((l) => l.category === 'mortgage' && l.securedOnAssetId === prop.id);
  const openLiability = p.onOpenLiability;
  return (
    <>
      {where.length > 0 && (
        <PropertySale key={`s${prop.id}`} scenarios={where} scenarioId={openId} property={prop} caseStartTaxYear={caseStartTaxYear} people={people} events={events} onSave={onSaveEvent} onDelete={onDeleteEvent} />
      )}
      <SubCard
        title="Linked records"
        note="So rent, mortgage interest and the sale all know which property they belong to."
        addLabel="Open Income"
        onAdd={p.onOpenIncome}
        addDisabled={!p.onOpenIncome}
        items={[
          // as the AddAsset board: what's linked, or what could be
          ...(rents.length
            ? rents.map((i) => ({ key: i.id, text: `Rent from it: ${i.description ?? 'rent'}, on Income`, editLabel: `Edit ${i.description ?? 'rent'} on Income`, onEdit: () => p.onOpenIncome?.() }))
            : [{ key: 'rent', text: 'Rent from it: add on Income (Rental), linked to this property' }]),
          ...(mortgages.length
            ? mortgages.map((l) => ({
              key: l.id, text: `A mortgage on it: ${l.name}, on Liabilities`,
              ...(openLiability ? { editLabel: `Edit ${l.name} on Liabilities`, onEdit: () => openLiability(l.id) } : {}),
            }))
            : [{ key: 'mortgage', text: 'A mortgage on it: add on Liabilities, linked to this property' }]),
        ]}
        empty=""
      />
    </>
  );
}
