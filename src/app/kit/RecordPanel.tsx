import type { ReactNode } from 'react';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '../components/ui/sheet';
import { Badge } from './Badge';
import { Button } from './Button';

/**
 * The panel for adding or editing a record on a facts page (FAT-184, board
 * FactIncome). 580px from the right; the body scrolls and the footer (Save,
 * Cancel, and Archive / Delete when editing) stays put. In edit mode
 * `typeLabel` shows the record's type, which can't change. A click outside
 * doesn't close it, so a stray click can't lose what was typed; Cancel, ×
 * and Escape do. With `formId`, Save submits that form (an InlineForm with
 * the same id); `notice` sits at the top of the body (FAT-186).
 */
export function RecordPanel({
  open, onOpenChange, kicker, title, typeLabel, saveLabel = 'Save', onSave, saving = false, onArchive, onDelete, formId, notice, children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  kicker?: ReactNode;
  title: string;
  typeLabel?: string;
  saveLabel?: string;
  onSave?: () => void;
  saving?: boolean;
  onArchive?: () => void;
  onDelete?: () => void;
  formId?: string;
  notice?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        // not-config: layout from the FAT-178 board
        className="w-full gap-0 border-line p-0 shadow-panel sm:max-w-[580px]"
        onInteractOutside={(e) => e.preventDefault()}
      >
        <div className="border-b border-line px-6 pt-5 pb-4 pr-12">
          {kicker && <p className="text-xs font-semibold uppercase tracking-[0.06em] text-ink-muted">{kicker}</p>}
          <SheetTitle className="text-lg font-semibold text-ink">{title}</SheetTitle>
          <SheetDescription className="sr-only">{title}</SheetDescription>
        </div>
        <div data-panel-body className="flex-1 overflow-y-auto px-6 py-5">
          {notice && <div className="mb-5">{notice}</div>}
          {typeLabel && (
            <p className="mb-5 flex flex-wrap items-center gap-2">
              <Badge tone="brand">{typeLabel}</Badge>
              <span className="text-[13px] text-ink-muted">The type can’t change once saved.</span>
            </p>
          )}
          {children}
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-line px-6 py-4">
          <Button type={formId ? 'submit' : 'button'} form={formId} onClick={formId ? undefined : onSave} disabled={saving}>{saving ? 'Saving…' : saveLabel}</Button>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button>
          {(onArchive || onDelete) && (
            <span className="ml-auto flex gap-2">
              {onArchive && <Button variant="ghost" onClick={onArchive}>Archive</Button>}
              {onDelete && <Button variant="ghost" className="text-danger" onClick={onDelete}>Delete</Button>}
            </span>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
