import type { ReactNode } from 'react';
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle } from '../components/ui/sheet';
import { Badge } from './Badge';
import { Button } from './Button';

/**
 * Room for the record panel beside a facts page's list (FAT-186): the panel doesn't cover the page, so on a wide
 * screen the list moves over and stays in view, as on the boards.
 */
// not-config: the panel's width, from the FAT-178 boards
export const panelSpace = (open: boolean) => (open ? 'lg:pr-[580px]' : '');

/**
 * The panel for adding or editing a record on a facts page (FAT-184, board FactIncome / FactPeople). 580px from the
 * right; the body scrolls and the footer (Save, Cancel, and Archive / Delete when editing) stays put. It doesn't
 * dim or block the page (FAT-186): the list stays usable beside it. In edit mode `typeLabel` shows the record's type,
 * which can't change. A click outside doesn't close it, so a stray click can't lose what was typed; Cancel, × and
 * Escape do. `description` shows under the title. With `formId`, Save submits that form (an InlineForm with the same id); `notice` sits at the top of the
 * body.
 */
export function RecordPanel({
  open, onOpenChange, kicker, title, description, typeLabel, saveLabel = 'Save', onSave, saving = false, onArchive, onDelete, formId, notice, children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  kicker?: ReactNode;
  title: string;
  /** A line under the title, e.g. "Only Base changes." */
  description?: string;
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
    <Sheet open={open} onOpenChange={onOpenChange} modal={false}>
      <SheetContent
        side="right"
        showClose={false}
        // not-config: layout from the FAT-178 board
        className="w-full gap-0 border-line p-0 shadow-panel sm:max-w-[580px]"
        onInteractOutside={(e) => e.preventDefault()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-line px-6 pt-[18px] pb-3.5">
          <div className="min-w-0">
            {kicker && <p className="text-xs text-ink-muted">{kicker}</p>}
            <SheetTitle asChild><h2 className="mt-0.5 text-lg font-semibold text-ink">{title}</h2></SheetTitle>
            <SheetDescription className={description ? 'mt-0.5 text-[12.5px] text-ink-muted' : 'sr-only'}>{description ?? title}</SheetDescription>
          </div>
          <SheetClose
            aria-label="Close"
            className="flex size-8 flex-none items-center justify-center rounded-[7px] border border-line-strong bg-surface text-lg leading-none text-ink outline-none hover:bg-surface-muted focus-visible:ring-[3px] focus-visible:ring-brand/30"
          >
            <span aria-hidden="true">×</span>
          </SheetClose>
        </div>
        <div data-panel-body className="flex-1 overflow-y-auto px-6 pt-4 pb-6">
          {notice && <div className="mb-4">{notice}</div>}
          {typeLabel && (
            <p className="mb-3.5 flex flex-wrap items-center gap-2">
              <Badge tone="brand">{typeLabel}</Badge>
              <span className="text-xs text-ink-muted">The type can’t change once saved.</span>
            </p>
          )}
          {children}
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-line px-6 py-3">
          <Button type={formId ? 'submit' : 'button'} form={formId} onClick={formId ? undefined : onSave} disabled={saving}>{saving ? 'Saving…' : saveLabel}</Button>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button>
          {(onArchive || onDelete) && (
            <span className="ml-auto flex gap-2">
              {onArchive && <Button variant="secondary" size="sm" onClick={onArchive}>Archive</Button>}
              {onDelete && <Button variant="secondary" size="sm" className="border-danger-line text-danger" onClick={onDelete}>Delete</Button>}
            </span>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
