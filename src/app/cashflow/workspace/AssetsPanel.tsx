import { useState, type ReactNode } from 'react';
import type {
  AssumptionOverride, Bond, BondSave, CasePersonProfile, CashAccount, CashAccountSave, Contribution, DcPension, IncomeWithDetails, Investment, InvestmentSave, Liability, OtherAsset, OtherAssetSave, Person, Property, PropertySave,
  Scenario, ScenarioEvent, ScenarioEventSave, StudentLoan, SubscriptionLot, SubscriptionLotSave,
} from '@calc/core/cashflow';
import { Link } from 'react-router';
import { Button, buttonStyles, ConfirmDialog, DataTable, InlineError, PageHeader, panelSpace, RecordGroup, RecordPanel, RecordRow, Td, Th, Tr, ViewSwitch } from '../../kit';
import { formatMoney, formatPoundsShort } from '../../format';
import { ASSET_TYPE_LABELS, assetGroups, assetRows, ownerTotals, riskSpread, type AssetGroup, type AssetRec } from '../assetList';
import { bondAllowanceTerms } from '../bonds';
import { AssetPlans } from '../components/AssetPlans';
import { BondForm } from '../components/BondForm';
import { CashAccountForm } from '../components/CashAccountForm';
import { InvestmentForm } from '../components/InvestmentForm';
import { OtherAssetForm } from '../components/OtherAssetForm';
import { PropertyForm } from '../components/PropertyForm';
import { toRepositoryError } from '../data/errors';
import { useRepository } from '../data/RepositoryProvider';
import { useViewPreference } from '../hooks/useViewPreference';
import { ventureTerms } from '../investments';
import { attitudeLine, riskTerms } from '../riskLevels';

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
  /** Businesses, cars, art and other assets (FAT-107). */
  otherAssets?: OtherAsset[];
  /** DC pensions the open scenario sees, the targets of a Bed and SIPP (FAT-177). */
  dcPensions?: DcPension[];
  /** Every scenario's plans, for transfers in a scenario other than the open one. */
  everyInvestment?: Investment[];
  everyCashAccount?: CashAccount[];
  everyBond?: Bond[];
  everyDcPension?: DcPension[];
  /** The settings' overrides, for the bond allowance's and the schemes' terms. */
  overrides?: AssumptionOverride[];
  /** The clients' profiles: each one's attitude to risk (FAT-171). */
  profiles?: CasePersonProfile[];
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
  /** The case's mortgages, loans and credit: a property lists the mortgages on it (FAT-102). */
  liabilities?: Liability[];
  /** The clients' student loans: owed, beside the assets in the Visual (FAT-111). */
  studentLoans?: StudentLoan[];
  /** Opens a mortgage on the Liabilities page. */
  onOpenLiability?: (id: string) => void;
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
const BLOCK: Record<string, { bg: string; ink: string }> = {
  Property: { bg: '#257DE0', ink: '#FFFFFF' },
  Pensions: { bg: '#F47230', ink: '#14171C' },
  'Investments and bonds': { bg: '#00B894', ink: '#14171C' },
  Cash: { bg: '#F2A600', ink: '#14171C' },
  Other: { bg: '#6B7280', ink: '#FFFFFF' },
};
/** What they owe, as the Assets board: red hatching. */
const OWED_HATCH = 'repeating-linear-gradient(135deg,#A32D2D 0 2px,#FCEBEB 2px 6px)';
/** "A, B and C". */
const sentenceList = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
/** A block names itself when it's at least this share of the total. */
const LABEL_SHARE = 0.1;
/** The tallest risk bar's height, % of the chart (room above for its value). */
const BAR_MAX = 80; // not-config: the board's chart

/**
 * The Assets page (FAT-73 to FAT-98; as the FactAssets and Assets boards from FAT-188): cash accounts, investments,
 * bonds, property and other assets (FAT-107), in Cards, Table or Visual views. A record opens in the panel beside the list, with what hangs off
 * it (sales, withdrawals, subscriptions, payments in, transfers) in sub-cards under its form. Adding is on its own page.
 * Pensions are on Pensions.
 */
export function AssetsPanel({
  caseId, clientId, valuationDate, people, cashAccounts, properties = [], incomes = [], investments = [], subscriptionLots = [], bonds = [], otherAssets = [], dcPensions = [],
  everyInvestment = investments, everyCashAccount = cashAccounts, everyBond = bonds, everyDcPension = dcPensions, overrides = [], profiles = [], scenario = null, events = [],
  caseStartTaxYear = Number(valuationDate.slice(0, 4)), scenarios = [], contributions = [], onOpenContribution, onOpenIncome, liabilities = [], studentLoans = [], onOpenLiability, initialOpen = null, notice = null, addPath, reload,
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
    ...otherAssets.map((record) => ({ kind: 'other' as const, record })),
  ];
  const risk = riskTerms(caseStartTaxYear, overrides, caseId, scenario?.id ?? null, profiles);
  const rows = assetRows(recs, { people, scenario, events, contributions, incomes, dcPensions, attitudes: risk.attitudes });
  const groups = assetGroups(rows);
  // the Visual's owned against owed (FAT-111, the Assets board): today's values, pensions included, debts as entered
  const pensionsToday = dcPensions.filter((p) => p.scenarioId == null).reduce((t, p) => t + p.fundValue, 0);
  const debts = [
    ...liabilities.map((l) => ({ id: l.id, name: l.name, value: l.balance })),
    ...studentLoans.map((l) => ({ id: l.id, name: `${people.find((p) => p.id === l.personId)?.firstName ?? 'Someone'}’s student loan`, value: l.balance })),
  ].filter((d) => d.value > 0);
  const owed = debts.reduce((t, d) => t + d.value, 0);
  const total = rows.reduce((t, r) => t + r.value, 0) + pensionsToday;
  const current = open ? recs.find((r) => r.record.id === open) ?? null : null;
  const panelOpen = current !== null;

  const live = scenarios.filter((s) => !s.archivedAt).sort((a, b) => a.sortOrder - b.sortOrder);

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
  const saveOther = async (id: string, v: OtherAssetSave) => { await repo.otherAssets.save(id, v); };

  async function remove(d: AssetRec) {
    setActionError(null);
    try {
      if (d.kind === 'cash') await repo.cashAccounts.delete(d.record.id);
      else if (d.kind === 'inv') await repo.investments.delete(d.record.id);
      else if (d.kind === 'bond') await repo.bonds.delete(d.record.id);
      else if (d.kind === 'other') await repo.otherAssets.delete(d.record.id);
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

  /** The open record's form, and what hangs off it. */
  const editing = (r: AssetRec): ReactNode => {
    const label = `Edit ${r.record.name}`;
    const k = r.record.id;
    const common = { formId: FORM_ID, caseId, clientId, valuationDate, people: clients, label, onDone: done };
    const form = r.kind === 'cash'
      ? <CashAccountForm key={k} {...common} record={r.record} scenario={scenario} onSave={(v) => saveCash(r.record.id, v)} />
      : r.kind === 'inv'
        ? <InvestmentForm key={k} {...common} record={r.record} scenario={scenario} venture={venture} risk={risk} onSave={(v) => saveInvestment(r.record.id, v)} />
        : r.kind === 'bond'
          ? <BondForm key={k} {...common} record={r.record} scenario={scenario} allowance={allowance(scenario?.id)} onSave={(v) => saveBond(r.record.id, v)} />
          : r.kind === 'other'
            ? <OtherAssetForm key={k} {...common} record={r.record} onSave={(v) => saveOther(r.record.id, v)} />
            : <PropertyForm key={k} {...common} record={r.record} onSave={(v) => saveProperty(r.record.id, v)} />;
    return (
      <>
        {form}
        <AssetPlans
          key={`plans${r.record.id}`} rec={r} caseId={caseId} caseStartTaxYear={caseStartTaxYear} people={people} overrides={overrides} scenarios={live}
          openScenarioId={scenario?.id ?? ''} events={events} subscriptionLots={subscriptionLots}
          everyInvestment={everyInvestment} everyCashAccount={everyCashAccount} everyBond={everyBond} everyDcPension={everyDcPension}
          contributions={contributions} incomes={incomes} onSaveEvent={saveEvent} onDeleteEvent={deleteEvent} onSaveLot={saveLot} onDeleteLot={deleteLot}
          onOpenContribution={onOpenContribution} onOpenIncome={onOpenIncome} liabilities={liabilities} onOpenLiability={onOpenLiability}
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
    if (d.kind === 'other') return `It is removed from this case and every scenario in it${events.some((e) => e.assetId === id && e.eventType === 'asset_sale') ? ', with its sales in every scenario' : ''}. Clones of the case keep their own copy.`;
    if (d.kind === 'bond') return `It is removed from this case and every scenario in it${events.some((e) => e.bondId === id) ? ', with its withdrawals in every scenario' : ''}. Clones of the case keep their own copy.`;
    return 'It is removed from this case and every scenario in it. Clones of the case keep their own copy.';
  };
  const DELETE_LABEL: Record<AssetRec['kind'], string> = { cash: 'Delete account', inv: 'Delete investment account', bond: 'Delete investment bond', prop: 'Delete property', other: 'Delete asset' };
  const ordered = groups.flatMap((g) => g.rows);

  return (
    <section aria-labelledby={TITLE_ID} className={panelSpace(panelOpen)}>
      <PageHeader
        id={TITLE_ID}
        title="Assets"
        description={recs.length > 0 || pensionsToday > 0
          ? `Net worth ${formatMoney(total - owed)} · assets ${formatMoney(total)} · owed ${formatMoney(owed)}`
          : 'Property, investments, bonds, cash and other assets. Pensions are on their own page.'}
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
            ? 'No assets added yet. Add each current account, savings account, cash ISA and Premium Bonds; each property; each investment account, ISA and Lifetime ISA; each investment bond, with its premiums; and any business, car, art or other asset.'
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
            <tr><Th>Name</Th><Th>Type</Th><Th>Owner</Th><Th num>Value</Th><Th>Risk level</Th><Th>Money in or out</Th></tr>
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
                <Td>{row.risk}{row.above && <span className="block text-xs text-danger">{row.above}</span>}</Td>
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
            {(() => {
              // the board's order: property, then pensions, then investments, cash and other assets
              const blocks = [
                ...groups.filter((g) => g.name === 'Property').map((g) => ({ name: g.name as string, total: g.total, id: g.rows[0].id as string | null })),
                ...(pensionsToday > 0 ? [{ name: 'Pensions', total: pensionsToday, id: null }] : []),
                ...groups.filter((g) => g.name !== 'Property').map((g) => ({ name: g.name as string, total: g.total, id: g.rows[0].id as string | null })),
              ];
              const owedShare = total > 0 ? Math.min(1, owed / total) : 0;
              return (
                <>
                  <div className="flex h-[150px] gap-[3px]">
                    {blocks.filter((g) => g.total > 0).map((g) => {
                      const b = BLOCK[g.name];
                      const wide = total > 0 && g.total / total >= LABEL_SHARE;
                      const inner = wide && <><span className="block truncate text-[13px] font-semibold">{g.name}</span><span className="block truncate text-[13px] tabular-nums">{formatMoney(g.total)}</span></>;
                      const style = { flex: `${g.total} 1 0`, background: b.bg, color: b.ink };
                      return g.id
                        ? <button key={g.name} type="button" aria-label={`${g.name} ${formatMoney(g.total)}`} onClick={() => select(g.id)} style={style} className="min-w-0 overflow-hidden rounded-md p-2.5 text-left">{inner}</button>
                        : <div key={g.name} role="img" aria-label={`${g.name} ${formatMoney(g.total)}, on Pensions`} style={style} className="min-w-0 overflow-hidden rounded-md p-2.5">{inner}</div>;
                    })}
                  </div>
                  {owed > 0 && (
                    <div role="img" aria-label={`Owed ${formatMoney(owed)}, to the same scale`} className="mt-1.5 flex h-11 gap-[3px]" style={{ width: `${owedShare * 100}%` }}>
                      <div className="flex-1 rounded-md" style={{ background: OWED_HATCH }} />
                    </div>
                  )}
                  <p className="mt-1.5 text-[13px] tabular-nums text-danger">
                    {owed > 0 ? `${sentenceList(debts.map((d) => `${d.name} ${formatMoney(d.value)}`))}, drawn to the same scale` : 'Nothing owed'}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-[18px] text-[13px] text-ink-2">
                    {blocks.map((g) => (
                      <span key={g.name} className="flex items-center gap-1.5 tabular-nums">
                        <span aria-hidden="true" className="size-2.5 rounded-sm" style={{ background: BLOCK[g.name].bg }} />{g.name} {formatMoney(g.total)}
                      </span>
                    ))}
                  </div>
                </>
              );
            })()}
          </section>
          <div className="mt-4 flex flex-wrap gap-4">
          <section aria-label="Who owns what" className="min-w-0 flex-[1_1_420px] rounded-2xl border border-line px-5 py-4">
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
          <section aria-label="Risk spread" className="min-w-0 flex-[1_1_420px] rounded-2xl border border-line px-5 py-4">
            <h2 className="mb-3 text-[15px] font-semibold text-ink">Investments and pensions by risk level</h2>
            {(() => {
              const spread = riskSpread(ordered, dcPensions);
              const max = Math.max(1, ...spread.map((s) => s.value));
              return (
                <>
                  <div className="grid h-[120px] grid-cols-7 items-end gap-1.5">
                    {spread.map((s) => (
                      <div key={s.level} className="flex h-full flex-col justify-end text-center" aria-label={`Risk ${s.level}: ${formatMoney(s.value)}`}>
                        <span className="text-[11px] tabular-nums text-ink-2">{s.value > 0 ? formatPoundsShort(s.value) : ''}</span>
                        <span className="mt-[3px] rounded-t-[3px] bg-ink" style={{ height: `${(s.value / max) * BAR_MAX}%` }} />
                      </div>
                    ))}
                  </div>
                  <div aria-hidden="true" className="mt-1.5 grid grid-cols-7 gap-1.5 text-center text-[11px] text-ink-muted">
                    {spread.map((s) => <span key={s.level}>{s.level}</span>)}
                  </div>
                </>
              );
            })()}
            <p className="mt-2 text-xs text-ink-muted">{attitudeLine(clients, risk.attitudes)}</p>
          </section>
          </div>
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
