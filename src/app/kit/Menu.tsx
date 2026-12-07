import { createContext, useContext, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { cn } from '../components/ui/utils';
import { Popover, PopoverContent, PopoverTrigger } from '../components/ui/popover';

const CloseMenu = createContext<() => void>(() => {});

/**
 * A button that opens a short list of links or actions (Tools, account).
 * Picking an item closes it; Escape and clicking away close it too.
 */
export function Menu({
  label, trigger, triggerClassName, children, align = 'end', width = 260,
}: { label: string; trigger: ReactNode; triggerClassName?: string; children: ReactNode; align?: 'start' | 'end'; width?: number }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger aria-label={label} aria-haspopup="menu" className={triggerClassName}>{trigger}</PopoverTrigger>
      <PopoverContent role="menu" aria-label={label} align={align} sideOffset={8} style={{ width }} className="rounded-xl border-line p-1.5 shadow-pop">
        <CloseMenu.Provider value={() => setOpen(false)}>{children}</CloseMenu.Provider>
      </PopoverContent>
    </Popover>
  );
}

const itemClass = 'flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-sm text-ink outline-none hover:bg-surface-muted focus-visible:bg-surface-muted';

export function MenuLink({ to, children }: { to: string; children: ReactNode }) {
  const close = useContext(CloseMenu);
  return <Link role="menuitem" to={to} onClick={close} className={itemClass}>{children}</Link>;
}

export function MenuItem({ onSelect, children, className }: { onSelect: () => void; children: ReactNode; className?: string }) {
  const close = useContext(CloseMenu);
  return <button type="button" role="menuitem" onClick={() => { close(); onSelect(); }} className={cn(itemClass, className)}>{children}</button>;
}

/** Non-interactive text at the top of a menu, e.g. who is signed in. */
export function MenuNote({ children }: { children: ReactNode }) {
  return <div className="border-b border-line-soft px-3 pt-1.5 pb-2.5 mb-1 text-xs text-ink-muted">{children}</div>;
}
