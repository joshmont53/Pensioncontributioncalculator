import { strategyFromSetting, type AssumptionOverride } from '@calc/core/cashflow';
import { CashFlowLayout, LoadStatus } from '../components/CashFlowLayout';
import type { OwnStrategy } from '../components/FundingSettings';
import { SettingsPanel } from '../components/SettingsPanel';
import { useRepository } from '../data/RepositoryProvider';
import { drawOrderPath } from '../funding';
import { useLoad } from '../hooks/useLoad';
import { firstSettingsYear } from '../settings';
import { cardClass } from '../../kit';

/** /cash-flow/settings: the adviser's own defaults (overrides at global level). */
export default function SettingsPage() {
  const repo = useRepository();
  const state = useLoad<AssumptionOverride[]>(() => repo.overrides.listGlobal(), [repo]);
  // the cases (and scenarios) with their own shortfall funding strategy, for Shortfall funding (FAT-113): loaded when
  // that section is opened
  const ownStrategies = async (): Promise<OwnStrategy[]> => {
    const [all, clients, cases, scenarios] = await Promise.all([repo.overrides.listAll(), repo.clients.list(), repo.cases.listAll(), repo.scenarios.listAll()]);
    const rows = all.filter((o) => o.key === 'funding.strategy' && o.scope !== 'global');
    const seen = new Set<string>();
    return rows.flatMap((o): OwnStrategy[] => {
      const c = cases.find((x) => x.id === o.caseId);
      const sc = scenarios.find((x) => (o.scenarioId ? x.id === o.scenarioId : x.caseId === o.caseId && x.isBase));
      const id = o.scenarioId ?? o.caseId ?? '';
      if (!c || !sc || seen.has(id)) return [];
      seen.add(id);
      const client = clients.find((x) => x.id === c.clientId);
      const label = [client?.name, c.name, o.scenarioId ? sc.name : null].filter(Boolean).join(' · ');
      return [{ id, label, href: drawOrderPath(c.id, sc.id), strategy: strategyFromSetting(o.value) }];
    });
  };
  const crumbs = [{ label: 'Clients', to: '/cash-flow' }, { label: 'Settings' }];

  return (
    <CashFlowLayout crumbs={crumbs}>
      <div className={`${cardClass} p-6 mb-6`}>
        <h1 className="text-xl font-semibold text-ink mb-1">Settings</h1>
        <p className="text-sm text-ink-muted">
          Your adviser defaults. They apply to every client unless a case or scenario overrides them. Anything you don’t override uses the
          shipped tax tables and default assumptions.
        </p>
      </div>
      {state.status === 'ready' ? (
        <SettingsPanel
          ctx={{ level: 'global', caseId: null, scenarioId: null }}
          overrides={state.data}
          firstYear={firstSettingsYear()}
          levelText="Adviser default: applies to every client unless a case or scenario overrides it."
          reload={state.reload}
          ownStrategies={ownStrategies}
        />
      ) : (
        <LoadStatus state={state} />
      )}
    </CashFlowLayout>
  );
}
