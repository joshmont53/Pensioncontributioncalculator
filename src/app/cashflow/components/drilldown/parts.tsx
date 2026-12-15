import type { ReactNode } from 'react';
import { INVESTMENT_WRAPPER_LABELS } from '@calc/core/cashflow';
import type { CapitalSourceRow } from '../../drilldown';
import { ringState, type Ring } from '../../yearSummary';
import { formatRate } from '../../../format';
import { color } from '../../../kit';
import { cn } from '../../../components/ui/utils';

// The drill-down's building blocks, styled after the FAT-190 boards: a bordered box with an uppercase caption, rows of
// label and amount, tiles, rings and bars.

export const TX = { pri: color.ink, sec: color.ink3, hint: color.inkMuted };
export const NET_BLUE = '#185FA5';
export const GOOD = color.brand;
export const BAD = color.danger;
/** Amber for a limit nearly used, as on the board. */
export const NEAR = '#C98A04';
/** Red for a limit gone over, as on the board. */
export const OVER = '#DC2626';

/** Client avatar colours, by order (as on the boards). */
const AVATARS = ['bg-[#E0ECFB] text-[#1E4F8A]', 'bg-[#FDE8D7] text-[#7C2D12]'];
export const PILLS = { earned: 'bg-[#E6F1FB] text-[#0C447C]', savings: 'bg-[#FAF0D7] text-[#7A5A12]', dividend: 'bg-[#EEE8F7] text-[#4E3380]', free: 'bg-[#E1F5EE] text-[#0F6E56]' };
/** The capital gains tax pill (asset sales), as in the prototype. */
export const CAPITAL_PILL = 'bg-[#FEF3E2] text-[#B45309]';

/** The pill on an asset sale row: CGT, tax-free in an ISA, or a Lifetime ISA's tax-free or charged withdrawal (FAT-97). */
export function capitalPill(r: CapitalSourceRow): { label: string; tone: string } {
  if (r.kind === 'isa') return { label: 'Tax-free (ISA)', tone: PILLS.free };
  if (r.kind === 'venture') return { label: `Exempt (${INVESTMENT_WRAPPER_LABELS[r.scheme ?? 'vct']})`, tone: PILLS.free };
  if (r.kind === 'lisa') {
    return r.charge && r.charge > 0 ? { label: `${formatRate(Number((r.charge / r.proceeds).toFixed(6)))} charge`, tone: CAPITAL_PILL } : { label: 'Tax-free (LISA)', tone: PILLS.free };
  }
  return { label: 'Capital gains tax', tone: CAPITAL_PILL };
}

/** The caption at the top of a box: small, uppercase, with a rule under it. */
export const capClass = 'mb-3 border-b border-line-soft pb-2.5 text-[11px] font-semibold uppercase tracking-[.08em] text-[#6B6B65]';

export function Card({ title, children, className = '', action, label }: { title: ReactNode; children: ReactNode; className?: string; action?: ReactNode; label?: string }) {
  return (
    <section aria-label={label ?? (typeof title === 'string' ? title : undefined)} className={cn('min-w-0 rounded-xl border border-line bg-white px-[18px] py-4', className)}>
      {action
        ? (
          <div className={cn(capClass, 'flex flex-wrap items-center justify-between gap-3 normal-case tracking-normal')}>
            <h3 className="text-[11px] font-semibold uppercase tracking-[.08em] text-[#6B6B65]">{title}</h3>
            {action}
          </div>
        )
        : <h3 className={capClass}>{title}</h3>}
      {children}
    </section>
  );
}

export function SectionLabel({ children }: { children: ReactNode }) {
  return <div className="mb-0.5 border-b border-line-soft pt-2.5 pb-1 text-[10.5px] font-semibold uppercase tracking-[.07em]" style={{ color: TX.hint }}>{children}</div>;
}

type RowKind = 'plain' | 'total' | 'grand';
export function Row({ label, note, value, kind = 'plain', valueColor, dim, labelColor }: {
  label: ReactNode; note?: ReactNode; value?: ReactNode; kind?: RowKind; valueColor?: string; dim?: boolean; labelColor?: string;
}) {
  const k = kind === 'total' ? 'font-semibold border-t border-line pt-2 mt-1 border-b-0'
    : kind === 'grand' ? 'font-bold text-[13.5px] border-t-2 border-ink pt-2.5 mt-1.5 border-b-0'
      : 'border-b border-[#F3F4F6] last:border-b-0';
  return (
    <div className={`flex items-baseline justify-between gap-2.5 py-1.5 text-[13px] ${k}`}>
      <span className="flex-1" style={{ color: labelColor ?? (kind === 'plain' ? TX.sec : TX.pri) }}>
        {label}
        {note && <span className="ml-1 text-[11px] font-normal" style={{ color: TX.hint }}>{note}</span>}
      </span>
      {value !== undefined && (
        <span className={`shrink-0 tabular-nums ${dim ? 'font-normal' : 'font-medium'}`} style={{ color: dim ? TX.hint : valueColor ?? TX.pri }}>{value}</span>
      )}
    </div>
  );
}

export function Avatar({ name, index, size = 'sm' }: { name: string; index: number; size?: 'sm' | 'md' }) {
  return (
    <span aria-hidden className={cn('inline-flex shrink-0 items-center justify-center rounded-full font-semibold', size === 'md' ? 'size-7 text-xs' : 'size-4 text-[8px]', AVATARS[index % AVATARS.length])}>
      {name[0]}
    </span>
  );
}

/** A headline figure in a box, as along the top of Income detail and Assets. */
export function Tile({ label, value, note, valueColor }: { label: string; value: ReactNode; note?: ReactNode; valueColor?: string }) {
  return (
    <div role="group" aria-label={label} className="rounded-xl border border-line bg-white px-[18px] py-4">
      <p className="text-xs" style={{ color: TX.hint }}>{label}</p>
      <p className="mt-1 text-[22px] font-semibold tabular-nums" style={{ color: valueColor ?? TX.pri }}>{value}</p>
      {note && <p className="mt-0.5 text-xs" style={{ color: TX.hint }}>{note}</p>}
    </div>
  );
}

export function Tiles({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{children}</div>;
}

/** A thin bar filled to a share, e.g. an allowance used. */
export function Bar({ share, fill = TX.pri, className }: { share: number; fill?: string; className?: string }) {
  return (
    <span aria-hidden className={cn('block h-1.5 overflow-hidden rounded-[3px] bg-[#F3F4F6]', className)}>
      <span className="block h-full rounded-[3px]" style={{ width: `${Math.max(0, Math.min(1, share)) * 100}%`, background: fill }} />
    </span>
  );
}

const RING_COLOURS: Record<Ring['key'], string> = { personal: '#1D4E3A', basic: '#1D4E3A', savings: '#F2A600', cgt: '#EE7FAC', isa: '#00B894', pension: '#257DE0', lsa: '#F47230' };

export function ringColour(r: Ring): string {
  const s = ringState(r);
  return s === 'over' ? OVER : s === 'near' ? NEAR : RING_COLOURS[r.key];
}

/** "37%", or "—" when the allowance isn't known. */
export function ringPct(r: Pick<Ring, 'used' | 'of'>): string {
  return r.of ? `${Math.round((r.used / r.of) * 100)}%` : '—';
}

/** A ring filled to the share of an allowance used, with its label, figures and any "Near the limit" or "Over the limit" badge. */
export function AllowanceRing({ ring: r, money, size = 84 }: { ring: Ring; money: (v: number) => string; size?: number }) {
  const share = r.of ? Math.min(1, r.used / r.of) : 0;
  const s = ringState(r);
  const of = r.of == null ? r.note : `${money(r.used)} of ${money(r.of)}`;
  return (
    <div className="flex flex-col items-center text-center">
      <div
        role="img" aria-label={r.of == null ? `${r.label}: ${r.note}` : `${r.label}: ${money(r.used)} of ${money(r.of)} used`}
        className="relative rounded-full" style={{ width: size, height: size, background: `conic-gradient(${ringColour(r)} 0 ${share * 360}deg, #EEF0F2 ${share * 360}deg 360deg)` }}
      >
        <div className="absolute inset-[10px] flex items-center justify-center rounded-full bg-white text-base font-semibold tabular-nums">{ringPct(r)}</div>
      </div>
      <p className="mt-2 text-[13px] font-medium">{r.label}</p>
      <p className="mt-0.5 text-xs tabular-nums" style={{ color: TX.hint }}>{of}</p>
      {s !== 'ok' && (
        <span className={cn('mt-1 rounded-[5px] px-[7px] py-0.5 text-[11px] font-semibold', s === 'over' ? 'bg-[#FCEBEB] text-[#A32D2D]' : 'bg-[#FFF3D6] text-[#6B4A0B]')}>
          {s === 'over' ? 'Over the limit' : 'Near the limit'}
        </span>
      )}
    </div>
  );
}

/** A note under a box, in the muted ink. */
export function Hint({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn('text-xs', className)} style={{ color: TX.hint }}>{children}</p>;
}

/** What every tab needs: the year, who's in it, and how to show money in the chosen basis. */
export interface DrillContext {
  year: import('@calc/core/cashflow').ProjectionYear;
  /** Living people, clients first. */
  people: import('@calc/core/cashflow').Person[];
  clients: import('@calc/core/cashflow').Person[];
  /** The year's settings (resolved rates and allowances), for allowances the engine doesn't report. */
  settings: Record<string, unknown>;
  basis: import('../../projection').Basis;
  firstYear: number;
  scenarioName: string;
  /** Divides by the CPI index in today's money. */
  k: number;
  money: (v: number) => string;
  name: (id: string) => string;
  avatarIndex: (id: string) => number;
  /** The case's DB pensions and annuities, for the pensions panel (FAT-110). */
  dbPensions?: readonly import('@calc/core/cashflow').DbPension[];
  annuities?: readonly import('@calc/core/cashflow').Annuity[];
  /** Every projected year, for an asset's history and what's planned (bond segments, when a debt is cleared). */
  years?: readonly import('@calc/core/cashflow').ProjectionYear[];
  /** The case's debts, VCT/EIS/SEIS subscriptions and properties, for what the engine doesn't report (FAT-110). */
  liabilities?: readonly import('@calc/core/cashflow').Liability[];
  subscriptionLots?: readonly import('@calc/core/cashflow').SubscriptionLot[];
  properties?: readonly PropertyFacts[];
  /** The scenario's Draw order page (FAT-116), linked from the shortfall's funding. */
  drawOrderHref?: string;
}

/** What the drill-down needs of a property: its name and, for the gain if sold, its base cost. */
export type PropertyFacts = Pick<import('@calc/core/cashflow').Property, 'id' | 'name'> & Partial<Pick<import('@calc/core/cashflow').Property, 'purchasePrice' | 'purchaseCosts' | 'capitalImprovements'>>;
