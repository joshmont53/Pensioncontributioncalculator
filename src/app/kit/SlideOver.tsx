import type { ReactNode } from 'react';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '../components/ui/sheet';

/**
 * Editor panel that slides in from the right over the workspace (480px), as in
 * the FAT-149 mockups. Title and description at the top, body scrolls, footer
 * (Save / Cancel) stays put.
 */
export function SlideOver({
  open, onOpenChange, title, description, footer, children,
}: { open: boolean; onOpenChange: (open: boolean) => void; title: ReactNode; description?: ReactNode; footer?: ReactNode; children: ReactNode }) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full gap-0 border-line p-0 shadow-panel sm:max-w-[480px]">
        <div className="border-b border-line px-6 pt-5 pb-4 pr-12">
          <SheetTitle className="text-lg font-semibold text-ink">{title}</SheetTitle>
          {description ? <SheetDescription className="mt-1 text-sm text-ink-muted">{description}</SheetDescription> : <SheetDescription className="sr-only">{title}</SheetDescription>}
        </div>
        <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-line px-6 py-4">{footer}</div>}
      </SheetContent>
    </Sheet>
  );
}
