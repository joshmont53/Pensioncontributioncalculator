import { useState } from 'react';
import { Link } from 'react-router';
import type { Case, Client, OverrideLevel, Person, Scenario } from '@calc/core/cashflow';
import { CaseSwitcher } from './CaseSwitcher';
import { HouseholdHeader } from './HouseholdHeader';
import { ScenarioList } from './ScenarioList';
import { SECTIONS, type Section, type SectionKey } from './sections';
import { SidebarIcon } from './icons';

const COLLAPSED_KEY = 'cashflow.sidebar.collapsed';

/** Whether the sidebar is collapsed, remembered in this browser (a display preference, not client data). */
export function useSidebarCollapsed(): [boolean, (v: boolean) => void] {
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(COLLAPSED_KEY) === '1';
    } catch {
      return false;
    }
  });
  const set = (v: boolean) => {
    setCollapsed(v);
    try {
      localStorage.setItem(COLLAPSED_KEY, v ? '1' : '0');
    } catch {
      // private browsing: just don't remember it
    }
  };
  return [collapsed, set];
}

interface Props {
  client: Client;
  /** Everyone in the household, archived included. */
  people: Person[];
  cases: Case[];
  caseRecord: Case | null;
  scenarios: Scenario[];
  scenarioId: string | null;
  incomeCount: number;
  pensionCount: number;
  /** Assets in the case (FAT-73: cash accounts). */
  assetCount?: number;
  /** Pension contributions and Gift Aid donations (FAT-83). */
  contributionCount?: number;
  /** Student loans so far (FAT-86). */
  liabilityCount?: number;
  spendingCount?: number;
  /** Protection policies in the case (FAT-104). */
  protectionCount?: number;
  /** The open scenario's transfers (FAT-189), shown as "Base · 2". */
  transferCount?: number;
  /** The section whose page is open, marked in the sidebar. */
  current: SectionKey | null;
  /** A section's page; null when it can't open here (no case yet). */
  sectionHref: (key: SectionKey) => string | null;
  scenarioHref: (s: Scenario) => string;
  settingsHref: string | null;
  settingsCurrent: boolean;
  /** In Settings (FAT-155): the levels to pick from, in place of the case, scenarios and facts. */
  settingsLevels?: SettingsLevels;
  reload: () => void;
}

export interface SettingsLevels {
  /** The scenario's chart. */
  back: string;
  levels: { level: OverrideLevel; name: string; note: string }[];
  current: OverrideLevel;
  onPick: (level: OverrideLevel) => void;
}

const heading = 'mb-1.5 text-[11px] font-semibold tracking-wide text-ink-muted uppercase';

/** The workspace's left sidebar (FAT-153): household, case switcher, scenarios, fact sections and Settings. Collapsible. */
export function WorkspaceSidebar(p: Props) {
  const [collapsed, setCollapsed] = useSidebarCollapsed();
  const living = p.people.filter((x) => !x.archivedAt);
  const notes: Partial<Record<SectionKey, string>> = { people: String(living.length), income: p.caseRecord ? String(p.incomeCount) : '', pensions: p.caseRecord ? String(p.pensionCount) : '', contributions: p.caseRecord ? String(p.contributionCount ?? 0) : '', assets: p.caseRecord ? String(p.assetCount ?? 0) : '', liabilities: p.caseRecord ? String(p.liabilityCount ?? 0) : '', spending: p.caseRecord ? String(p.spendingCount ?? 0) : '', protection: p.caseRecord ? String(p.protectionCount ?? 0) : '' };
  const open = p.scenarios.find((s) => s.id === p.scenarioId);
  if (p.caseRecord && open) notes.transfers = `${open.name} · ${p.transferCount ?? 0}`;

  return (
    <aside
      aria-label="Client"
      className={`flex-none border-b border-line bg-surface-sunken lg:min-h-full lg:border-r lg:border-b-0 ${collapsed ? 'lg:w-16' : 'lg:w-66'}`}
    >
      <div className="space-y-5 px-4 py-5">
        <div className="flex items-start gap-2">
          {!collapsed && <div className="min-w-0 flex-1"><HouseholdHeader client={p.client} people={p.people} reload={p.reload} /></div>}
          <button
            type="button"
            onClick={() => setCollapsed(!collapsed)}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-expanded={!collapsed}
            className="flex size-8 flex-none items-center justify-center rounded-lg border border-line bg-surface text-ink-2 hover:bg-surface-muted"
          >
            <SidebarIcon />
          </button>
        </div>

        {!collapsed && p.settingsLevels && <LevelPicker {...p.settingsLevels} />}

        {!collapsed && !p.settingsLevels && (
          <>
            <CaseSwitcher clientId={p.client.id} cases={p.cases} current={p.caseRecord} reload={p.reload} />

            {p.caseRecord && (
              <ScenarioList caseId={p.caseRecord.id} scenarios={p.scenarios} currentId={p.scenarioId} linkTo={p.scenarioHref} reload={p.reload} />
            )}

            <SectionNav title="Plan" sections={SECTIONS.filter((s) => s.group === 'plan')} current={p.current} href={p.sectionHref} note={(s) => (s.later ? s.later.when : '')} />
            <SectionNav
              title="Facts"
              sections={SECTIONS.filter((s) => s.group === 'facts')}
              current={p.current}
              href={p.sectionHref}
              note={(s) => (s.later ? s.later.when : p.sectionHref(s.key) === null ? 'Needs a case' : notes[s.key] ?? '')}
            />

            {p.settingsHref && (
              <div className="border-t border-line pt-3">
                <Link
                  to={p.settingsHref}
                  aria-current={p.settingsCurrent ? 'page' : undefined}
                  className={`block rounded-lg px-2.5 py-2 text-sm ${p.settingsCurrent ? 'bg-brand-soft font-medium text-brand' : 'text-ink-2 hover:bg-surface-muted'}`}
                >
                  Settings and assumptions
                </Link>
              </div>
            )}
          </>
        )}
      </div>
    </aside>
  );
}

/** One group of sections (Plan or Facts): links to each section's page, the open one marked. */
function SectionNav({ title, sections, current, href, note }: {
  title: string; sections: Section[]; current: SectionKey | null; href: (key: SectionKey) => string | null; note: (s: Section) => string;
}) {
  return (
    <nav aria-label={title}>
      <h2 className={heading}>{title}</h2>
      <ul className="space-y-0.5">
        {sections.map((s) => {
          const to = href(s.key);
          const on = s.key === current;
          const body = (
            <>
              <span>{s.label}</span>
              <span className="text-xs text-ink-muted tabular-nums">{note(s)}</span>
            </>
          );
          const row = 'flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-sm';
          return (
            <li key={s.key}>
              {to ? (
                <Link to={to} aria-current={on ? 'page' : undefined} className={`${row} ${on ? 'bg-brand-soft font-medium text-brand' : 'text-ink-2 hover:bg-surface-muted'}`}>{body}</Link>
              ) : (
                <span aria-disabled="true" className={`${row} text-ink-muted`}>{body}</span>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** Whose settings to show, as in the Settings mockup: your defaults, the case or the scenario. */
function LevelPicker({ back, levels, current, onPick }: SettingsLevels) {
  return (
    <div>
      <Link to={back} className="block rounded-lg px-2.5 py-2 text-sm text-ink-2 hover:bg-surface-muted">← Back to the cash flow</Link>
      <nav aria-label="Settings for" className="mt-4">
        <h2 className={heading}>Settings for</h2>
        <ul className="space-y-0.5">
          {levels.map((l) => {
            const on = l.level === current;
            return (
              <li key={l.level}>
                <button
                  type="button"
                  aria-pressed={on}
                  onClick={() => onPick(l.level)}
                  className={`w-full rounded-lg px-2.5 py-2 text-left text-sm ${on ? 'bg-brand-soft text-brand' : 'text-ink-2 hover:bg-surface-muted'}`}
                >
                  <span className="block truncate font-medium">{l.name}</span>
                  <span className="block text-xs text-ink-muted">{l.note}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </nav>
      <p className="mt-4 px-2.5 text-xs leading-relaxed text-ink-muted">A scenario uses the case’s settings, which use yours, unless it overrides them.</p>
    </div>
  );
}
