import type { HTMLAttributes, TableHTMLAttributes, TdHTMLAttributes, ThHTMLAttributes } from 'react';
import { cn } from '../components/ui/utils';

/** A table in a bordered, horizontally scrolling frame. Use Th/Td for cells; add `num` for figures. */
export function DataTable({ className, frameClassName, ...props }: TableHTMLAttributes<HTMLTableElement> & { frameClassName?: string }) {
  return (
    <div className={cn('overflow-x-auto rounded-xl border border-line bg-surface', frameClassName)}>
      <table className={cn('w-full border-collapse text-sm', className)} {...props} />
    </div>
  );
}

export function Th({ className, num, ...props }: ThHTMLAttributes<HTMLTableCellElement> & { num?: boolean }) {
  return (
    <th
      className={cn('border-b border-line bg-surface-muted px-4 py-2.5 text-xs font-medium whitespace-nowrap text-ink-muted', num ? 'text-right' : 'text-left', className)}
      {...props}
    />
  );
}

export function Td({ className, num, ...props }: TdHTMLAttributes<HTMLTableCellElement> & { num?: boolean }) {
  return <td className={cn('border-b border-line-soft px-4 py-3 text-ink-2', num && 'text-right tabular-nums', className)} {...props} />;
}

/** A body row; `selected` shades it and marks it aria-current. */
export function Tr({ className, selected, ...props }: HTMLAttributes<HTMLTableRowElement> & { selected?: boolean }) {
  return <tr aria-current={selected ? 'true' : undefined} className={cn('last:[&>td]:border-b-0', selected && 'bg-surface-muted', className)} {...props} />;
}
