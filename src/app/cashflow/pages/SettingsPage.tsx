import type { AssumptionOverride } from '@calc/core/cashflow';
import { CashFlowLayout, LoadStatus } from '../components/CashFlowLayout';
import { SettingsPanel } from '../components/SettingsPanel';
import { useRepository } from '../data/RepositoryProvider';
import { useLoad } from '../hooks/useLoad';
import { firstSettingsYear } from '../settings';
import { cardClass } from '../../kit';

/** /cash-flow/settings: the adviser's own defaults (overrides at global level). */
export default function SettingsPage() {
  const repo = useRepository();
  const state = useLoad<AssumptionOverride[]>(() => repo.overrides.listGlobal(), [repo]);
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
        />
      ) : (
        <LoadStatus state={state} />
      )}
    </CashFlowLayout>
  );
}
