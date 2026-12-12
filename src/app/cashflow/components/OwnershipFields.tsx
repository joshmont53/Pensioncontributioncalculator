import type { ReactNode } from 'react';
import type { Person } from '@calc/core/cashflow';
import { ChoiceField } from '../../kit';
import { PanelInput } from './panelFields';

/** The owner pills' value for a plan owned by the first two clients. */
export const JOINT = 'joint';

/**
 * The "Ownership" fields of an asset's form (FAT-188, board FactAssets): Owner as pills (each client's first name, then
 * Joint when two clients can share it), and the first client's share when joint. `children` go after them (Held as).
 */
export function OwnershipFields({ idPrefix, people, owner, onOwner, allowJoint, share, onShare, showShare = true, errors, hint, children }: {
  idPrefix: string;
  /** Clients who can own it; joint is between the first two. */
  people: Person[];
  owner: string;
  onOwner: (v: string) => void;
  allowJoint: boolean;
  share: string;
  onShare: (v: string) => void;
  /** Whether a joint plan's share is asked (a property held as joint tenants is half each). */
  showShare?: boolean;
  errors: { owners?: string; firstShare?: string };
  hint?: string;
  children?: ReactNode;
}) {
  const joint = owner === JOINT && allowJoint;
  const options = [
    ...people.map((p) => ({ value: p.id, label: p.firstName })),
    ...(allowJoint && people.length >= 2 ? [{ value: JOINT, label: 'Joint' }] : []),
  ];
  return (
    <div className="grid gap-3.5 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <ChoiceField id={`${idPrefix}-owner`} label="Owner" options={options} value={owner || null} onChange={onOwner} error={errors.owners} hint={hint} />
      </div>
      {joint && children}
      {joint && showShare && (
        <PanelInput id={`${idPrefix}-share`} label={`${people[0].firstName}’s share`} kind="pct" value={share} onChange={onShare} error={errors.firstShare} hint="Joint plans can be split unevenly" />
      )}
    </div>
  );
}
