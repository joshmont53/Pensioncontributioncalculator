import { useState, type ReactNode } from 'react';
import { isVentureWrapper } from '@calc/core/cashflow';
import type {
  AssumptionOverride, Bond, BondSave, CashAccount, CashAccountSave, Contribution, DcPension, IncomeWithDetails, Investment, InvestmentSave, Person, Property, PropertySave,
  Scenario, ScenarioEvent, ScenarioEventSave, SubscriptionLot, SubscriptionLotSave,
} from '@calc/core/cashflow';
import { Link } from 'react-router';
import { Button, buttonStyles, ConfirmDialog, DataTable, InlineError, PageHeader, panelSpace, RecordGroup, RecordPanel, RecordRow, SubCard, Td, Th, Tr, ViewSwitch } from '../../kit';
import { formatMoney } from '../../format';
import { ASSET_TYPE_LABELS, assetGroups, assetRows, ownerTotals, type AssetGroup, type AssetRec } from '../assetList';
import { bondAllowanceTerms } from '../bonds';
import { BondForm } from '../components/BondForm';
import { BondWithdrawals } from '../components/BondWithdrawals';
import { CashAccountForm } from '../components/CashAccountForm';
import { InvestmentForm } from '../components/InvestmentForm';
import { InvestmentSales } from '../components/InvestmentSales';
import { PaidIn } from '../components/PaidIn';
import { PlanTransfers } from '../components/PlanTransfers';
import { PropertyForm } from '../components/PropertyForm';
import { PropertySale } from '../components/PropertySale';
import { SubscriptionLots } from '../components/SubscriptionLots';
import { contributionSummary } from '../contributions';
import { toRepositoryError } from '../data/errors';
import { useRepository } from '../data/RepositoryProvider';
import { useViewPreference } from '../hooks/useViewPreference';
import { lisaTerms, lotsFor, subscriptionSummary, subscriptionsFor, ventureTerms } from '../investments';
import { bondTransferTargets, investmentTransferTargets, planWrapper, transfersFor } from '../transfers';

interface Props {
  caseId: string;
  clientId: string;
  valuationDate: string;
  /** Everyone in the household, archived included (a record may name someone since archived). */
  people: Person[];
  /** The plans the open scenario sees: the case's, and those new in it (FAT-172). */
  cashAccounts: CashAccount[];
  properties?: Property[];
  /** The case's incomes: each property's rent, and the Lifetime ISA payments' amounts. */
  incomes?: IncomeWithDetails[];
  investments?: Investment[];
  /** VCT, EIS and SEIS holdings' existing subscriptions (FAT-98). */
  subscriptionLots?: SubscriptionLot[];
  bonds?: Bond[];
  /** DC pensions the open scenario sees, the targets of a Bed and SIPP (FAT-177). */
  dcPensions?: DcPension[];
  /** Every scenario's plans, for transfers in a scenario other than the open one. */
  everyInvestment?: Investment[];
  everyCashAccount?: CashAccount[];
  everyBond?: Bond[];
  everyDcPension?: DcPension[];
  /** The settings' overrides, for the bond allowance's and the schemes' terms. */
  overrides?: AssumptionOverride[];
  scenario?: Scenario | null;
  /** Every scenario's events. */
  events?: ScenarioEvent[];
  /** The case's first tax year, the default first year of a sale. */
  caseStartTaxYear?: number;
  /** The case's scenarios, for the pills on what hangs off a record. */
  scenarios?: Scenario[];
  /** The case's payments: Lifetime ISA payments are listed on the account they go into. */
  contributions?: Contribution[];
  /** Opens a payment on the Contributions page, or adds one into an account (FAT-187: they're edited there). */
  onOpenContribution?: (to: { id: string } | { assetId: string }) => void;
  /** Opens the Income page, where a property's rent is. */
  onOpenIncome?: () => void;
  /** Opens this record's panel straight away (`?asset=`, e.g. after the Add asset page saves). */
  initialOpen?: string | null;
  /** Shown at the top, e.g. a plan the Add asset page couldn't save. */
  notice?: string | null;
  /** The Add asset page. */
  addPath: string;
  reload: () => void;
}

const FORM_ID = 'asset-form';
const TITLE_ID = 'assets-title';

/** The Visual's block colours, as the Assets board. */
const BLOCK: Record<AssetGroup, { bg: string; ink: string }> = {
  Property: { bg: '#257DE0', ink: '#FFFFFF' },
  'Investments and bonds': { bg: '#00B894', ink: '#14171C' },
  Cash: { bg: '#F2A600', ink: '#14171C' },
};
/** A block names itself when it's at least this share of the total. */
const LABEL_SHARE = 0.1;
const TRANSFERS_NOTE = 'All of a scenario’s transfers are also on the Transfers page, with the other plans.';

/**
 * The Assets page (FAT-73 to FAT-98; as the FactAssets and Assets boards from FAT-188): cash accounts, investments,
 * bonds and property, in Cards, Table or Visual views. A record opens in the panel beside the list, with what hangs off
 * it (sales, withdrawals, subscriptions, payments in, transfers) in sub-cards under its form. Adding is on its own page.
 * Pensions are on Pensions.
 */
export function AssetsPanel({
  caseId, clientId, valuationDate, people, cashAccounts, properties = [], incomes = [], investments = [], subscriptionLots = [], bonds = [], dcPensions = [],
  everyInvestment = investments, everyCashAccount = cashAccounts, everyBond = bonds, everyDcPension = dcPensions, overrides = [], scenario = null, events = [],
  caseStartTaxYear = Number(valuationDate.slice(0, 4)), scenarios = [], contributions = [], onOpenContribution, onOpenIncome, initialOpen = null, notice = null, addPath, reload,
}: Props) {
  const repo = useRepository();
  const [view, setView] = useViewPreference('facts.assets', ['cards', 'table', 'visual'], 'cards');
  const [open, setOpen] = useState<string | null>(initialOpen);
  const [deleting, setDeleting] = useState<AssetRec | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const clients = people.filter((p) => p.isClient && !p.archivedAt && !p.dateOfDeath);

  const recs: AssetRec[] = [
    ...properties.map((record) => ({ kind: 'prop' as const, record })),
    ...investments.map((record) => ({ kind: 'inv' as const, record })),
    ...bonds.map((record) => ({ kind: 'bond' as const, record })),
    ...cashAccounts.map((record) => ({ kind: 'cash' as const, record })),
  ];
  const rows = assetRows(recs, { people, scenario, events, contributions, incomes, dcPensions });
  const groups = assetGroups(rows);
  const total = rows.reduce((t, r) => t + r.value, 0);
  const current = open ? recs.find((r) => r.record.id === open) ?? null : null;
  const panelOpen = current !== null;

  const live = scenarios.filter((s) => !s.archivedAt).sort((a, b) => a.sortOrder - b.sortOrder);
  const openId = scenario?.id ?? '';
  // a plan new in a scenario is only in that one
  const scenariosOf = (r: AssetRec) => {
    const own = r.kind === 'prop' ? null : r.record.scenarioId;
    return own ? live.filter((s) => s.id === own) : live;
  };
  const inScenario = <T extends { scenarioId: string | null }>(list: readonly T[], id: string) => list.filter((x) => x.scenarioId == null || x.scenarioId === id);

  function select(id: string | null) {
    setActionError(null);
    setOpen(id);
  }
  const close = () => setOpen(null);
  const done = () => { reload(); close(); };

  async function saveEvent(id: string | null, values: ScenarioEventSave) {
    await repo.scenarioEvents.save(id, values);
    reload();
  }
  async function deleteEvent(id: string) {
    await repo.scenarioEvents.delete(id);
    reload();
  }
  async function saveLot(id: string | null, values: SubscriptionLotSave) {
    await repo.subscriptionLots.save(id, values);
    reload();
  }
  async function deleteLot(id: string) {
    await repo.subscriptionLots.delete(id);
    reload();
  }
  const saveCash = async (id: string, v: CashAccountSave) => { await repo.cashAccounts.save(id, v); };
  const saveInvestment = async (id: string, v: InvestmentSave) => { await repo.investments.save(id, v); };
  const saveBond = async (id: string, v: BondSave) => { await repo.bonds.save(id, v); };
  const saveProperty = async (id: string, v: PropertySave) => { await repo.properties.save(id, v); };

  async function remove(d: AssetRec) {
    setActionError(null);
    try {
      if (d.kind === 'cash') await repo.cashAccounts.delete(d.record.id);
      else if (d.kind === 'inv') await repo.investments.delete(d.record.id);
      else if (d.kind === 'bond') await repo.bonds.delete(d.record.id);
      else await repo.properties.delete(d.record.id);
      close();
      reload();
    } catch (e) {
      setActionError(toRepositoryError(e).message);
    }
  }

  const rentsOf = (p: Property) => incomes.filter((i) => i.rental?.propertyAssetId === p.id);
  const venture = ventureTerms(caseStartTaxYear, overrides, caseId, scenario?.id);
  const allowance = (scenarioId?: string) => bondAllowanceTerms(caseStartTaxYear, overrides, caseId, scenarioId);
  const summaryPlans = [
    ...[...everyInvestment, ...everyCashAccount].map((p) => ({ id: p.id, name: p.name, wrapper: planWrapper(p) })),
    ...everyBond.map((b) => ({ id: b.id, name: b.name })),
    ...everyDcPension.map((d) => ({ id: d.id, provider: d.provider, wrapper: 'pension' as const })),
  ];
  const planTransfers = (r: AssetRec, p: Investment | CashAccount | Bond) => {
    const where = scenariosOf(r);
    if (where.length === 0) return null;
    if (r.kind === 'inv' && isVentureWrapper(r.record.wrapper)) {
      return <SubCard title="Transfers in each scenario" note={`${TRANSFERS_NOTE} Nothing can be transferred out of a VCT, EIS or SEIS.`} items={[]} empty="None." />;
    }
    const bond = r.kind === 'bond';
    return (
      <PlanTransfers
        key={`t${p.id}`}
        scenarios={where}
        scenarioId={openId}
        title="Transfers in each scenario"
        note={bond ? TRANSFERS_NOTE : `${TRANSFERS_NOTE} Into an ISA, the owner must be one of this account’s owners.`}
        source={{ id: p.id, name: p.name, personId: p.owners.length === 1 ? p.owners[0].personId : null }}
        targetsIn={(s) => (r.kind === 'bond'
          ? bondTransferTargets(r.record, inScenario(everyBond, s.id), people, s.name)
          : investmentTransferTargets(p as Investment | CashAccount, inScenario(everyInvestment, s.id), inScenario(everyCashAccount, s.id), s.name, inScenario(everyDcPension, s.id)))}
        caseStartTaxYear={caseStartTaxYear}
        holders={people.filter((h) => p.owners.some((o) => o.personId === h.id))}
        transfersIn={(id) => transfersFor(events, id, p.id)}
        summaryPlans={summaryPlans}
        noTargets={bond
          ? 'None. To move it, add a bond for them first (new in this scenario), or one for the other client to assign it to.'
          : 'None. To transfer it, add an ISA or account for them first (it can be new in this scenario).'}
        onSave={saveEvent}
        onDelete={deleteEvent}
      />
    );
  };

  /** The open record's form, and what hangs off it. */
  const editing = (r: AssetRec): ReactNode => {
    const label = `Edit ${r.record.name}`;
    const where = scenariosOf(r);
    if (r.kind === 'cash') {
      const a = r.record;
      return (
        <>
          <CashAccountForm key={a.id} formId={FORM_ID} caseId={caseId} clientId={clientId} valuationDate={valuationDate} people={clients} record={a} scenario={scenario} label={label} onSave={(v) => saveCash(a.id, v)} onDone={done} />
          {planTransfers(r, a)}
        </>
      );
    }
    if (r.kind === 'inv') {
      const i = r.record;
      const scheme = isVentureWrapper(i.wrapper) ? i.wrapper : null;
      const lisaPayments = contributions.filter((c) => c.assetId === i.id)
        .map((c) => ({ key: c.id, id: c.id, text: contributionSummary(c, incomes, caseStartTaxYear) }));
      return (
        <>
          <InvestmentForm key={i.id} formId={FORM_ID} caseId={caseId} clientId={clientId} valuationDate={valuationDate} people={clients} record={i} scenario={scenario} label={label} venture={venture} onSave={(v) => saveInvestment(i.id, v)} onDone={done} />
          {scheme && <SubscriptionLots key={`l${i.id}`} caseId={caseId} investment={i} scheme={scheme} lots={lotsFor(subscriptionLots, i.id)} caseStartTaxYear={caseStartTaxYear} terms={venture} onSave={saveLot} onDelete={deleteLot} />}
          {where.length > 0 && (
            <>
              <InvestmentSales
                key={`s${i.id}`} scenarios={where} scenarioId={openId} investment={i} caseStartTaxYear={caseStartTaxYear} people={people} events={events}
                onSave={saveEvent} onDelete={deleteEvent} lisa={i.wrapper === 'lisa' ? (id) => lisaTerms(caseStartTaxYear, overrides, caseId, id) : undefined}
              />
              {/* payments into a GIA or ISA arrive with FAT-103: only a Lifetime ISA and a VCT, EIS or SEIS can be paid into today */}
              {(scheme || i.wrapper === 'lisa') && <PaidIn
                key={`p${i.id}`} scenarios={where} scenarioId={openId}
                itemsIn={(id) => [
                  ...lisaPayments,
                  ...subscriptionsFor(events, id, i.id).map((e) => ({ key: e.id, id: e.id, text: subscriptionSummary(e) })),
                ]}
                onOpen={onOpenContribution ? (id) => onOpenContribution({ id }) : undefined}
                onAdd={onOpenContribution ? () => onOpenContribution({ assetId: i.id }) : undefined}
              />}
            </>
          )}
          {planTransfers(r, i)}
        </>
      );
    }
    if (r.kind === 'bond') {
      const b = r.record;
      return (
        <>
          <BondForm key={b.id} formId={FORM_ID} caseId={caseId} clientId={clientId} valuationDate={valuationDate} people={clients} record={b} scenario={scenario} label={label} allowance={allowance(scenario?.id)} onSave={(v) => saveBond(b.id, v)} onDone={done} />
          {where.length > 0 && <BondWithdrawals key={`w${b.id}`} scenarios={where} scenarioId={openId} bond={b} caseStartTaxYear={caseStartTaxYear} people={people} events={events} allowance={allowance} onSave={saveEvent} onDelete={deleteEvent} />}
          {planTransfers(r, b)}
        </>
      );
    }
    const p = r.record;
    const rents = rentsOf(p);
    return (
      <>
        <PropertyForm key={p.id} formId={FORM_ID} caseId={caseId} clientId={clientId} valuationDate={valuationDate} people={clients} record={p} label={label} onSave={(v) => saveProperty(p.id, v)} onDone={done} />
        {where.length > 0 && <PropertySale key={`s${p.id}`} scenarios={where} scenarioId={openId} property={p} caseStartTaxYear={caseStartTaxYear} people={people} events={events} onSave={saveEvent} onDelete={deleteEvent} />}
        <SubCard
          title="Linked records"
          note="So rent, mortgage interest and the sale all know which property they belong to."
          addLabel="Open Income"
          onAdd={onOpenIncome}
          items={rents.map((i) => ({ key: i.id, text: `Rent from it: ${i.description ?? 'rent'}, on Income`, editLabel: `Edit ${i.description ?? 'rent'} on Income`, onEdit: () => onOpenIncome?.() }))}
          empty="No rent from it. Rent is added on Income (Rental), linked to this property."
        />
      </>
    );
  };

  const deleteNote = (d: AssetRec): string => {
    const id = d.record.id;
    if (d.kind === 'prop') {
      return rentsOf(d.record).length > 0
        ? 'It has rental income under Income, which must be deleted first.'
        : `It is removed from this case and every scenario in it${events.some((e) => e.propertyId === id) ? ', with its sales' : ''}. Clones of the case keep their own copy.`;
    }
    if (d.kind === 'inv') return `It is removed from this case and every scenario in it${events.some((e) => e.investmentId === id) ? ', with its sales in every scenario' : ''}. Clones of the case keep their own copy.`;
    if (d.kind === 'bond') return `It is removed from this case and every scenario in it${events.some((e) => e.bondId === id) ? ', with its withdrawals in every scenario' : ''}. Clones of the case keep their own copy.`;
    return 'It is removed from this case and every scenario in it. Clones of the case keep their own copy.';
  };
  const DELETE_LABEL: Record<AssetRec['kind'], string> = { cash: 'Delete account', inv: 'Delete investment account', bond: 'Delete investment bond', prop: 'Delete property' };
  const ordered = groups.flatMap((g) => g.rows);

  return (
    <section aria-labelledby={TITLE_ID} className={panelSpace(panelOpen)}>
      <PageHeader
        id={TITLE_ID}
        title="Assets"
        description="Property, investments, bonds, cash and other assets. Pensions are on their own page."
        actions={(
          <>
            <Button variant="secondary" disabled title="Arrives in Phase 12">Import from a fact-find</Button>
            <ViewSwitch label="View" value={view} onChange={setView} />
            {clients.length > 0
              ? <Link to={addPath} className={buttonStyles({})}>Add asset</Link>
              : <Button disabled title="Add the clients under People first">Add asset</Button>}
          </>
        )}
      />
      {notice && <InlineError className="mb-4">{notice}</InlineError>}
      {actionError && !panelOpen && <InlineError className="mb-4">{actionError}</InlineError>}

      {recs.length === 0 && (
        <p className="mb-4 text-sm text-ink-muted">
          {clients.length
            ? 'No assets added yet. Add each current account, savings account and cash ISA; each property; each investment account, ISA and Lifetime ISA; and each investment bond, with its premiums.'
            : 'Add the clients under People first; assets are owned by clients.'}
        </p>
      )}

      {view === 'cards' && groups.map((g) => (
        <RecordGroup key={g.name} title={g.name} total={formatMoney(g.total)}>
          {g.rows.map((row) => (
            <RecordRow
              key={row.id} label={`Open ${row.title}, ${row.owner}`} title={row.title} sub={row.sub} tags={row.tags} value={formatMoney(row.value)}
              onSelect={() => select(row.id)} selected={open === row.id}
            />
          ))}
        </RecordGroup>
      ))}

      {view === 'table' && ordered.length > 0 && (
        <DataTable aria-label="Assets" className="min-w-[720px]">
          <thead>
            <tr><Th>Name</Th><Th>Type</Th><Th>Owner</Th><Th num>Value</Th><Th>Money in or out</Th></tr>
          </thead>
          <tbody>
            {ordered.map((row) => (
              <Tr key={row.id} selected={open === row.id}>
                <Td className="font-medium text-ink">
                  <button type="button" onClick={() => select(row.id)} aria-label={`Open ${row.title}, ${row.owner}`} className="text-left hover:underline">{row.title}</button>
                </Td>
                <Td>{row.typeLabel}</Td>
                <Td>{row.owner}</Td>
                <Td num>{formatMoney(row.value)}</Td>
                <Td className="text-ink-muted">{row.flow}</Td>
              </Tr>
            ))}
          </tbody>
        </DataTable>
      )}

      {view === 'visual' && ordered.length > 0 && (
        <>
          <section aria-label="What they own" className="rounded-2xl border border-line px-5 py-4">
            <h2 className="mb-3 text-[15px] font-semibold text-ink">What they own, and what they owe</h2>
            <div className="flex h-[150px] gap-[3px]">
              {groups.filter((g) => g.total > 0).map((g) => {
                const b = BLOCK[g.name];
                const wide = total > 0 && g.total / total >= LABEL_SHARE;
                return (
                  <button
                    key={g.name} type="button" aria-label={`${g.name} ${formatMoney(g.total)}`} onClick={() => select(g.rows[0].id)}
                    style={{ flex: `${g.total} 1 0`, background: b.bg, color: b.ink }} className="min-w-0 overflow-hidden rounded-md p-2.5 text-left"
                  >
                    {wide && <><span className="block truncate text-[13px] font-semibold">{g.name}</span><span className="block truncate text-[13px] tabular-nums">{formatMoney(g.total)}</span></>}
                  </button>
                );
              })}
            </div>
            <div className="mt-3 flex flex-wrap gap-[18px] text-[13px] text-ink-2">
              {groups.map((g) => (
                <span key={g.name} className="flex items-center gap-1.5 tabular-nums">
                  <span aria-hidden="true" className="size-2.5 rounded-sm" style={{ background: BLOCK[g.name].bg }} />{g.name} {formatMoney(g.total)}
                </span>
              ))}
            </div>
            <p className="mt-2 text-xs text-ink-muted">Debts are drawn to the same scale once mortgages and loans arrive (Phase 4).</p>
          </section>
          <section aria-label="Who owns what" className="mt-4 rounded-2xl border border-line px-5 py-4">
            <h2 className="mb-3 text-[15px] font-semibold text-ink">Who owns what</h2>
            {(() => {
              const owners = ownerTotals(ordered, people);
              const max = Math.max(1, ...owners.map((o) => o.value));
              return owners.map((o) => (
                <div key={o.name} className="grid grid-cols-[60px_1fr_90px] items-center gap-2.5 py-1.5 text-[13px]">
                  <span>{o.name}</span>
                  <span className="h-3.5 rounded-[3px] bg-surface-sunken"><span className="block h-full rounded-[3px] bg-[#257DE0]" style={{ width: `${(o.value / max) * 100}%` }} /></span>
                  <span className="text-right tabular-nums">{formatMoney(o.value)}</span>
                </div>
              ));
            })()}
            <p className="mt-2 text-xs text-ink-muted">Joint plans count half each unless split unevenly.</p>
          </section>
        </>
      )}

      <p className="mt-5 text-[13px] text-ink-muted">
        Click a record to edit it. Facts are the same in every scenario; plans for a scenario sit on the record, under “in each scenario”.
      </p>

      <RecordPanel
        open={panelOpen}
        onOpenChange={(o) => !o && close()}
        kicker={current ? `Assets · ${ASSET_TYPE_LABELS[current.kind]}` : 'Assets'}
        title={current ? `Edit: ${current.record.name}` : ''}
        typeLabel={current ? ASSET_TYPE_LABELS[current.kind] : undefined}
        saveLabel="Save changes"
        formId={FORM_ID}
        onDelete={current ? () => setDeleting(current) : undefined}
      >
        {actionError && <InlineError className="mb-4">{actionError}</InlineError>}
        {current && editing(current)}
      </RecordPanel>

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={deleting?.kind === 'cash' ? `Delete the ${deleting.record.name} account?` : `Delete ${deleting?.record.name ?? 'it'}?`}
        description={deleting ? deleteNote(deleting) : ''}
        confirmLabel={deleting ? DELETE_LABEL[deleting.kind] : 'Delete'}
        onConfirm={() => deleting && remove(deleting)}
      />
    </section>
  );
}
