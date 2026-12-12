import type { FormEvent, ReactNode } from 'react';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '../components/ui/alert-dialog';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../components/ui/dialog';
import { cn } from '../components/ui/utils';
import { Button, buttonStyles } from './Button';

/**
 * A form in a dialog: title, description, fields, then Cancel and the save
 * button. `footer` replaces the buttons when a form needs more (e.g. Remove).
 */
export function FormDialog({
  open, onOpenChange, title, description, onSubmit, children, saving = false, submitLabel, footer, wide = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  onSubmit: (e: FormEvent) => void;
  children: ReactNode;
  saving?: boolean;
  submitLabel?: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={cn('rounded-2xl border-line p-6 shadow-pop', wide && 'max-h-[90vh] overflow-y-auto sm:max-w-xl')}>
        <form onSubmit={onSubmit} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle className="text-ink">{title}</DialogTitle>
            {description && <DialogDescription className="text-ink-muted">{description}</DialogDescription>}
          </DialogHeader>
          {children}
          <DialogFooter>
            {footer ?? (
              <>
                <Button variant="secondary" onClick={() => onOpenChange(false)} disabled={saving}>Cancel</Button>
                <Button type="submit" disabled={saving}>{saving ? 'Saving…' : submitLabel}</Button>
              </>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** "Are you sure?" dialog. */
export function ConfirmDialog({
  open, onOpenChange, title, description, confirmLabel, onConfirm, danger = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: ReactNode;
  confirmLabel: string;
  onConfirm: () => void;
  danger?: boolean;
}) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="rounded-2xl border-line shadow-pop">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-ink">{title}</AlertDialogTitle>
          <AlertDialogDescription className="text-ink-muted">{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel className={buttonStyles({ variant: 'secondary' })}>Cancel</AlertDialogCancel>
          <AlertDialogAction className={buttonStyles({ variant: danger ? 'danger' : 'primary' })} onClick={onConfirm}>{confirmLabel}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/**
 * A wide dialog to read something in full, e.g. a card's full working: title, a line under it, actions beside the
 * title (such as "Copy as text"), and the close button.
 */
export function ViewDialog({
  open, onOpenChange, title, description, actions, children,
}: { open: boolean; onOpenChange: (open: boolean) => void; title: ReactNode; description?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto rounded-2xl border-line p-6 shadow-pop sm:max-w-5xl">
        <DialogHeader className="flex-row flex-wrap items-start justify-between gap-3 pr-8">
          <div>
            <DialogTitle className="text-ink">{title}</DialogTitle>
            {description && <DialogDescription className="mt-1 text-ink-muted">{description}</DialogDescription>}
          </div>
          {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}
