import { useState, type ReactNode } from 'react';
import {
  isAccountPayment, isBondTopUp, isVentureWrapper, resolveYearConfig, settingNumber,
  type AssumptionOverride, type Bond, type CashAccount, type Contribution, type ContributionSave, type DcPension, type IncomeWithDetails, type Investment, type Person, type Scenario, type ScenarioEvent,
} from '@calc/core/cashflow';
import { Button, ConfirmDialog, InlineError, PageHeader, panelSpace, RecordGroup, RecordPanel, RecordRow, TypeTiles } from '../../kit';
import { fullName } from '../clients';
import { useRepository } from '../data/RepositoryProvider';
import { toRepositoryError } from '../data/errors';
import { contributionSummary, contributionYearly, employmentLabel, giftAidFor, lisaAgeNote, lisaPaymentsOf, pensionContributionsOf } from '../contributions';
import { lisaTerms, subscriptionSummary } from '../investments';
import { groupCopies, type CopyChanges, type CopyGroup } from '../subscriptionCopies';
import { PaymentForm, PensionContributionForm } from '../components/ContributionPanelForm';
import { SubscriptionPanelForm } from '../components/SubscriptionPanelForm';
import { AccountPaymentForm, BondTopUpForm } from '../components/AccountPaymentPanelForm';
import { accountPaymentSummary, bondTopUpSummary, payableAccounts, paymentYearly } from '../accountPayments';
import { bondAllowanceTerms } from '../bonds';
import { formatMoney } from '../../format';

interface Props {
  caseId: string;
  clientId: string;
  caseStartTaxYear: number;
  /** Everyone in the household, archived included (a record may name someone since archived). */
  people: Person[];
  contributions: Contribution[];
  /** The pots the open scenario sees. */
  dcPensions: DcPension[];
  incomes: IncomeWithDetails[];
  /** Investments: the Lifetime ISAs payments go into (FAT-97) and the VCT, EIS and SEIS holdings subscribed to. */
  investments?: Investment[];
  /** The settings' overrides, for the Lifetime ISA terms. */
  overrides?: AssumptionOverride[];
  /** The open scenario and the case's scenarios and events: subscriptions are per scenario. */
  scenario?: Scenario | null;
  scenarios?: Scenario[];
  events?: ScenarioEvent[];
  /** Cash accounts and bonds the open scenario sees: payments and top-ups go into them (FAT-103). */
  cashAccounts?: CashAccount[];
  bonds?: Bond[];
  /** Every scenario's plans, to name a payment into another scenario's new plan. */
  everyPlan?: { id: string; name: string }[];
  /** Add asset with the plan new in the open scenario, coming back here; and Add asset as usual. */
  newPlanHref?: (kind: 'isa' | 'bond') => string;
  addPlanHref?: string;
  /**
   * Opens a payment (its id, or a subscription copy's event id) or, with 'new', the add panel; `pot` chooses the pension,
   * `asset` the Lifetime ISA or VCT, EIS or SEIS holding (FAT-188, "Add on Contributions" on its record).
   */
  initial?: { contribution: string | null; pot: string | null; asset?: string | null };
  reload: () => void;
}

/**
 * How many rows the Contributions page lists, for the side menu: the contributions, and each group of copies of a VCT,
 * EIS or SEIS subscription, a payment into an account or a bond top-up across the live scenarios (FAT-103).
 */
export function contributionRowCount(contributions: readonly Contribution[], events: readonly ScenarioEvent[], scenarios: readonly Scenario[], investments: readonly Investment[]): number {
  const live = scenarios.filter((s) => !s.archivedAt).sort((a, b) => a.sortOrder - b.sortOrder);
  const liveEvents = events.filter((e) => live.some((s) => s.id === e.scenarioId));
  const holdings = investments.filter((i) => isVentureWrapper(i.wrapper) && i.scenarioId == null);
  return contributions.length
    + groupCopies(liveEvents.filter((e) => holdings.some((h) => h.id === e.investmentId)), live).length
    + groupCopies(liveEvents.filter((e) => isAccountPayment(e.eventType) || isBondTopUp(e.eventType)), live).length;
}

type Kind = 'pension' | 'isa' | 'lisa' | 'venture' | 'bond' | 'gift_aid';
type Rec = { key: string; personId: string } & ({ kind: 'pension' | 'lisa' | 'gift_aid'; c: Contribution } | { kind: 'venture' | 'isa' | 'bond'; group: CopyGroup });
/** A joint account's payments are listed under "Joint". */
const JOINT = 'joint';

/** The add tiles and type names, as the FactContributions board. */
const TILES: { value: Kind; label: string; description: string }[] = [
  { value: 'pension', label: 'Pension contribution', description: 'Salary sacrifice, net pay, relief at source, employer only' },
  { value: 'isa', label: 'ISA or general account', description: 'Stocks and shares ISA, cash ISA, general account, savings' },
  { value: 'lisa', label: 'Lifetime ISA payment', description: '25% government bonus' },
  { value: 'venture', label: 'VCT, EIS or SEIS', description: 'Income tax relief; carry back' },
  { value: 'bond', label: 'Bond top-up', description: 'A new premium with its own segments' },
  { value: 'gift_aid', label: 'Gift Aid donation', description: 'Extends the basic-rate band' },
];
const TYPE_LABELS = Object.fromEntries(TILES.map((t) => [t.value, t.label])) as Record<Kind, string>;
const ADD_LABELS: Record<Kind, string> = {
  pension: 'Add pension contribution', isa: 'Add payment', lisa: 'Add Lifetime ISA payment', venture: 'Add VCT, EIS or SEIS', bond: 'Add bond top-up', gift_aid: 'Add Gift Aid donation',
};

const FORM_ID = 'contribution-form';
const TITLE_ID = 'contributions-title';

/**
 * The Contributions page (FAT-83; as the FactContributions board from FAT-187): all money going in, grouped by person.
 * Pension contributions, Lifetime ISA payments and Gift Aid are case facts, the same in every scenario; a VCT, EIS or
 * SEIS subscription is saved into each scenario ticked, and matching copies show as one row.
 */
export function ContributionsPanel({
  caseId, clientId, caseStartTaxYear, people, contributions, dcPensions, incomes, investments = [], overrides = [], scenario = null, scenarios = [], events = [],
  cashAccounts = [], bonds = [], everyPlan = [], newPlanHref = () => '', addPlanHref = '',
  initial = { contribution: null, pot: null }, reload,
}: Props) {
  const repo = useRepository();
  const live = scenarios.filter((s) => !s.archivedAt).sort((a, b) => a.sortOrder - b.sortOrder);
  const holdings = investments.filter((i) => isVentureWrapper(i.wrapper) && i.scenarioId == null);
  // an archived scenario's copies are left as they are: only the live scenarios' are grouped and edited
  const liveEvents = events.filter((e) => live.some((s) => s.id === e.scenarioId));
  const groups = groupCopies(liveEvents.filter((e) => holdings.some((h) => h.id === e.investmentId)), live);
  const groupKey = (g: CopyGroup) => `v:${g.events[0].id}`;
  // payments into accounts and bond top-ups (FAT-103), copies per scenario as subscriptions are
  const paymentGroups = groupCopies(liveEvents.filter((e) => isAccountPayment(e.eventType) || isBondTopUp(e.eventType)), live);
  const accounts = payableAccounts(investments, cashAccounts);
  const startOpen = (() => {
    const id = initial.contribution;
    if (!id || id === 'new') return null;
    const g = [...groups, ...paymentGroups].find((x) => x.events.some((e) => e.id === id));
    return g ? groupKey(g) : id;
  })();
  const [open, setOpen] = useState<string | null>(startOpen);
  // false: not adding; null: adding, no type picked yet
  const startAsset = initial.contribution === 'new' && initial.asset ? investments.find((i) => i.id === initial.asset) ?? null : null;
  const startPlan = initial.contribution === 'new' && initial.asset ? initial.asset : null;
  const startKind: Kind | null = initial.pot ? 'pension' : startAsset?.wrapper === 'lisa' ? 'lisa' : startAsset && isVentureWrapper(startAsset.wrapper) ? 'venture'
    : startPlan && accounts.some((a) => a.id === startPlan) ? 'isa' : startPlan && bonds.some((b) => b.id === startPlan) ? 'bond' : null;
  const [adding, setAdding] = useState<Kind | null | false>(initial.contribution === 'new' ? startKind : false);
  const [initialPot] = useState(initial.pot);
  const [initialAsset] = useState(startAsset?.id ?? startPlan ?? null);
  const [deleting, setDeleting] = useState<Rec | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const byId = new Map(people.map((p) => [p.id, p]));
  const nameOf = (id: string) => (id === JOINT ? 'Joint' : byId.has(id) ? fullName(byId.get(id)!) : 'Someone no longer in the household');
  const planName = (id: string | null) => accounts.find((a) => a.id === id)?.name ?? bonds.find((b) => b.id === id)?.name ?? everyPlan.find((x) => x.id === id)?.name ?? 'a plan no longer in the case';
  const payerOf = (g: CopyGroup) => g.events[0].personId ?? JOINT;
  const clients = people.filter((p) => p.isClient && !p.archivedAt && !p.dateOfDeath);
  const terms = lisaTerms(caseStartTaxYear, overrides, caseId, scenario?.id ?? null);
  const isaLimit = settingNumber(resolveYearConfig(caseStartTaxYear, { overrides: [...overrides], caseId, scenarioId: scenario?.id ?? undefined }), 'isa.annualLimit');
  const lisas = investments.filter((i) => i.wrapper === 'lisa');
  const holdingOf = (g: CopyGroup) => holdings.find((h) => h.id === g.events[0].investmentId)!;

  const personIds = [...people.map((p) => p.id), JOINT];
  const paymentsOf = (pid: string, kind: 'isa' | 'bond') => paymentGroups
    .filter((g) => payerOf(g) === pid && (kind === 'bond') === isBondTopUp(g.events[0].eventType))
    .map((group) => ({ key: groupKey(group), personId: pid, kind, group }));
  const all: Rec[] = personIds.flatMap((pid) => [
    ...pensionContributionsOf(contributions, pid).map((c) => ({ key: c.id, personId: pid, kind: 'pension' as const, c })),
    ...paymentsOf(pid, 'isa'),
    ...lisaPaymentsOf(contributions, pid).map((c) => ({ key: c.id, personId: pid, kind: 'lisa' as const, c })),
    ...groups.filter((g) => holdingOf(g).owners[0]?.personId === pid).map((group) => ({ key: groupKey(group), personId: pid, kind: 'venture' as const, group })),
    ...paymentsOf(pid, 'bond'),
    ...giftAidFor(contributions, pid).map((c) => ({ key: c.id, personId: pid, kind: 'gift_aid' as const, c })),
  ]);
  const current = open ? all.find((r) => r.key === open) ?? null : null;
  const panelOpen = adding !== false || current !== null;

  const titleOf = (r: Rec): string => {
    if (r.kind === 'venture') return `Into ${holdingOf(r.group).name}`;
    if (r.kind === 'isa' || r.kind === 'bond') return `Into ${planName(r.group.events[0].targetAssetId)}`;
    if (r.kind === 'gift_aid') return `Gift Aid to ${r.c.charityName ?? 'charity'}`;
    if (r.kind === 'lisa') return `Into ${investments.find((i) => i.id === r.c.assetId)?.name ?? 'a Lifetime ISA'}`;
    return `Into ${dcPensions.find((d) => d.id === r.c.assetId)?.provider ?? 'a pension'}`;
  };
  /** The first year's amount a year, and whether it's paid every year. */
  const yearly = (r: Rec): { amount: number | null; recurring: boolean } => {
    if (r.kind === 'isa' || r.kind === 'bond') return paymentYearly(r.group.events[0]);
    if (r.kind === 'venture') {
      const p = r.group.events[0].params as { amount?: number; endTaxYear?: number | null };
      return { amount: p.amount ?? null, recurring: p.endTaxYear != null };
    }
    return { amount: contributionYearly(r.c, incomes), recurring: r.c.frequency !== 'one_off' };
  };

  function select(key: string) {
    setActionError(null);
    setAdding(false);
    setOpen(key);
  }
  function close() {
    setAdding(false);
    setOpen(null);
  }
  const done = () => { reload(); close(); };
  const save = async (id: string | null, values: ContributionSave) => { await repo.contributions.save(id, values); };
  async function apply(changes: Extract<CopyChanges, { ok: true }>) {
    try {
      for (const [id, values] of changes.save) await repo.scenarioEvents.save(id, values);
      for (const id of changes.remove) await repo.scenarioEvents.delete(id);
    } catch (e) {
      // what did save is shown, so trying again updates those copies rather than adding them twice
      reload();
      throw e;
    }
  }
  async function remove(r: Rec) {
    setActionError(null);
    try {
      if (r.kind === 'venture' || r.kind === 'isa' || r.kind === 'bond') for (const e of r.group.events) await repo.scenarioEvents.delete(e.id);
      else await repo.contributions.delete(r.c.id);
      close();
      reload();
    } catch (e) {
      setActionError(toRepositoryError(e).message);
    }
  }

  const row = (r: Rec) => {
    const { amount, recurring } = yearly(r);
    const value = amount == null ? '' : `${formatMoney(amount)}${recurring ? ' a year' : ' once'}`;
    let sub: string;
    const tags: string[] = [];
    if (r.kind === 'venture' || r.kind === 'isa' || r.kind === 'bond') {
      sub = r.kind === 'venture' ? subscriptionSummary(r.group.events[0]) : r.kind === 'isa' ? accountPaymentSummary(r.group.events[0]) : bondTopUpSummary(r.group.events[0]);
      const ids = r.group.scenarioIds;
      tags.push(...(live.length > 1 && live.every((s) => ids.includes(s.id)) ? ['Every scenario'] : live.length === 1 && ids.includes(live[0].id) ? ['Every scenario'] : live.filter((s) => ids.includes(s.id)).map((s) => s.name)));
    } else {
      sub = contributionSummary(r.c, incomes, caseStartTaxYear);
      const job = r.c.employmentIncomeId ? incomes.find((i) => i.id === r.c.employmentIncomeId) : null;
      if (job) tags.push(`Through: ${employmentLabel(job)}`);
      const person = byId.get(r.personId);
      const note = r.kind === 'lisa' && person ? lisaAgeNote(r.c, person, caseStartTaxYear, terms) : null;
      if (note?.level === 'none') tags.push(note.text);
    }
    return (
      <RecordRow
        key={r.key} label={`Open ${titleOf(r)}, ${nameOf(r.personId)}`} title={titleOf(r)} sub={sub} value={value} tags={tags}
        onSelect={() => select(r.key)} selected={open === r.key}
      />
    );
  };

  const common = { formId: FORM_ID, caseId, clientId, caseStartTaxYear, clients, people, onSave: save, onDone: done };
  const form = (kind: Kind, r: Rec | null): ReactNode => {
    const label = r ? `Edit ${titleOf(r)}, ${nameOf(r.personId)}` : ADD_LABELS[kind];
    const c = r && (r.kind === 'pension' || r.kind === 'lisa' || r.kind === 'gift_aid') ? r.c : null;
    const copies = {
      formId: FORM_ID, label, caseId, caseStartTaxYear, scenarios: live, openScenarioId: scenario?.id ?? live[0]?.id ?? '',
      group: r && (r.kind === 'isa' || r.kind === 'bond') ? r.group : null, events: liveEvents, initialAssetId: initialAsset,
      newPlanHref: newPlanHref(kind === 'bond' ? 'bond' : 'isa'), addPlanHref, onApply: apply, onDone: done,
    };
    if (kind === 'isa') return <AccountPaymentForm key={r?.key ?? 'isa'} {...copies} clients={clients} people={people} accounts={accounts} isaLimit={isaLimit} />;
    if (kind === 'bond') return <BondTopUpForm key={r?.key ?? 'bond'} {...copies} bonds={bonds} allowanceRateText={bondAllowanceTerms(caseStartTaxYear, overrides, caseId, scenario?.id).rateText} />;
    if (kind === 'pension') return <PensionContributionForm key={r?.key ?? 'pension'} {...common} label={label} contribution={c} pots={dcPensions} incomes={incomes} initialPotId={initialPot} />;
    if (kind === 'lisa' || kind === 'gift_aid') return <PaymentForm key={r?.key ?? kind} {...common} label={label} kind={kind} contribution={c} lisas={lisas} initialLisaId={initialAsset} terms={terms} />;
    return (
      <SubscriptionPanelForm
        key={r?.key ?? 'venture'} formId={FORM_ID} label={label} caseId={caseId} caseStartTaxYear={caseStartTaxYear} clients={clients} people={people} holdings={holdings} initialHoldingId={initialAsset}
        scenarios={live} openScenarioId={scenario?.id ?? live[0]?.id ?? ''} group={r?.kind === 'venture' ? r.group : null} events={liveEvents} onApply={apply} onDone={done}
      />
    );
  };

  const byPerson = personIds.filter((pid) => all.some((r) => r.personId === pid));
  return (
    <section aria-labelledby={TITLE_ID} className={panelSpace(panelOpen)}>
      <PageHeader
        id={TITLE_ID}
        title="Contributions"
        description="All money going in: pensions, ISAs, general accounts, bonds, VCT, EIS and SEIS, and Gift Aid."
        actions={(
          <Button onClick={() => { setOpen(null); setActionError(null); setAdding(null); }} disabled={clients.length === 0} title={clients.length === 0 ? 'Add the clients under People first' : undefined}>
            Add contribution
          </Button>
        )}
      />
      {actionError && !panelOpen && <InlineError className="mb-4">{actionError}</InlineError>}
      {all.length === 0 && (
        <p className="mb-4 text-sm text-ink-muted">
          {clients.length ? 'Nothing paid in yet. Add each client’s pension contributions, payments into ISAs and accounts, Lifetime ISA payments, VCT, EIS and SEIS subscriptions, bond top-ups and Gift Aid donations.' : 'Add the clients under People first.'}
        </p>
      )}

      {byPerson.map((pid) => {
        const mine = all.filter((r) => r.personId === pid);
        const total = mine.map(yearly).filter((y) => y.recurring && y.amount != null).reduce((t, y) => t + (y.amount as number), 0);
        return (
          <RecordGroup key={pid} title={nameOf(pid)} total={total > 0 ? `${formatMoney(total)} a year` : undefined}>
            {mine.map(row)}
          </RecordGroup>
        );
      })}

      <p className="mt-5 rounded-[10px] bg-surface-muted px-3.5 py-3 text-[13px] text-ink-2">
        One place for every payment in. Each holding on Assets lists what is paid into it, with a link back here. Pension contributions, Lifetime ISA
        payments and Gift Aid are the same in every scenario; payments into ISAs and accounts, bond top-ups and VCT, EIS and SEIS can differ by scenario, so they say which scenarios they are in.
        One-off moves between plans (Bed and ISA, pension transfers) are on the plan they leave.
      </p>
      <p className="mt-5 text-[13px] text-ink-muted">
        Click a record to edit it. Facts are the same in every scenario; plans for a scenario sit on the record, under “in each scenario”.
      </p>

      <RecordPanel
        open={panelOpen}
        onOpenChange={(o) => !o && close()}
        kicker={current ? `Contributions · ${TYPE_LABELS[current.kind]}` : 'Contributions'}
        title={current ? `Edit: ${titleOf(current)}` : 'Add contribution'}
        typeLabel={current ? TYPE_LABELS[current.kind] : undefined}
        saveLabel={current ? 'Save changes' : adding ? ADD_LABELS[adding] : 'Add contribution'}
        formId={FORM_ID}
        onDelete={current ? () => setDeleting(current) : undefined}
      >
        {actionError && <InlineError className="mb-4">{actionError}</InlineError>}
        {adding !== false && (
          <>
            <TypeTiles options={TILES} value={adding} onChange={(k) => setAdding(k)} />
            {adding && form(adding, null)}
          </>
        )}
        {current && form(current.kind, current)}
      </RecordPanel>

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={deleting?.kind === 'isa' ? 'Delete this payment?' : deleting?.kind === 'bond' ? 'Delete this top-up?' : deleting?.kind === 'venture' ? 'Delete this subscription?' : deleting?.kind === 'lisa' ? 'Delete this Lifetime ISA payment?' : deleting?.kind === 'gift_aid' ? 'Delete this Gift Aid donation?' : 'Delete this contribution?'}
        description={deleting ? (deleting.kind === 'venture' || deleting.kind === 'isa' || deleting.kind === 'bond'
          ? `${deleting.kind === 'venture' ? subscriptionSummary(deleting.group.events[0]) : deleting.kind === 'isa' ? accountPaymentSummary(deleting.group.events[0]) : bondTopUpSummary(deleting.group.events[0])}. It’s removed from every scenario it’s in.`
          : `${contributionSummary(deleting.c, incomes, caseStartTaxYear)}. It’s removed from every scenario.`) : ''}
        confirmLabel={deleting?.kind === 'isa' ? 'Delete payment' : deleting?.kind === 'bond' ? 'Delete top-up' : deleting?.kind === 'venture' ? 'Delete subscription' : deleting?.kind === 'lisa' ? 'Delete payment' : deleting?.kind === 'gift_aid' ? 'Delete donation' : 'Delete contribution'}
        onConfirm={() => deleting && remove(deleting)}
      />
    </section>
  );
}
