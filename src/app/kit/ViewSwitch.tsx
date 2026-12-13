import type { ViewMode } from '@calc/core';
import { SegmentedControl } from './Segmented';

const LABELS: Record<ViewMode, string> = { cards: 'Cards', table: 'Table', visual: 'Visual' };
const ALL: ViewMode[] = ['cards', 'table', 'visual'];

/**
 * The Cards / Table / Visual switch at the top right of a workspace tab
 * (FAT-184). A tab that has no visual passes `views={['cards', 'table']}`.
 * Remembering the choice is the caller's job (useViewPreference). `labels`
 * renames a view, e.g. Protection's visual is its "Timeline".
 */
export function ViewSwitch({
  label, value, onChange, views = ALL, labels, className,
}: { label: string; value: ViewMode; onChange: (v: ViewMode) => void; views?: ViewMode[]; labels?: Partial<Record<ViewMode, string>>; className?: string }) {
  return <SegmentedControl label={label} value={value} onChange={onChange} className={className} options={views.map((v) => ({ value: v, label: labels?.[v] ?? LABELS[v] }))} />;
}
