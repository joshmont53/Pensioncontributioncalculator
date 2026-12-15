import { forwardRef, type ComponentProps, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from 'react';
import { Label } from '../components/ui/label';
import { cn } from '../components/ui/utils';

const control = 'w-full min-w-0 rounded-lg border border-line bg-surface px-3 text-sm text-ink outline-none transition-[color,box-shadow] '
  + 'placeholder:text-ink-muted focus-visible:border-brand focus-visible:ring-[3px] focus-visible:ring-brand/20 '
  + 'disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-danger aria-invalid:ring-danger/15';

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...props }, ref) {
  return <input ref={ref} className={cn(control, 'h-9 py-1', className)} {...props} />;
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...props }, ref) {
  return <textarea ref={ref} className={cn(control, 'min-h-16 resize-y py-2', className)} {...props} />;
});

/** Native select styled like Input (simple, accessible, easy to test). */
export function NativeSelect({ className, ...props }: ComponentProps<'select'>) {
  return <select className={cn(control, 'h-9 py-1', className)} {...props} />;
}

export { Label };

/** Label, control, optional hint and error, wired up for screen readers. */
export function Field({ id, label, error, hint, optional = false, children }: { id: string; label: string; error?: string; hint?: ReactNode; optional?: boolean; children: ReactNode }) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id} className="text-ink">{label}{optional && <span className="font-normal text-ink-muted"> (optional)</span>}</Label>
      {children}
      {hint && !error && <p className="text-xs text-ink-muted">{hint}</p>}
      {error && <p id={`${id}-error`} className="text-sm text-danger">{error}</p>}
    </div>
  );
}

/** A box with a unit inside it, before or after the figure (the facts boards: "£ 150,000", "0.6 %"). */
export const AffixInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { prefix?: string; suffix?: string }>(function AffixInput({ className, prefix, suffix, ...props }, ref) {
  return (
    <div className={cn(
      'flex h-9 items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3 focus-within:border-brand focus-within:ring-[3px] focus-within:ring-brand/20',
      'has-[input[aria-invalid=true]]:border-danger', className,
    )}>
      {prefix && <span aria-hidden="true" className="text-sm text-ink-muted">{prefix}</span>}
      <input ref={ref} inputMode="decimal" className="h-full min-w-0 flex-1 bg-transparent text-sm text-ink tabular-nums outline-none" {...props} />
      {suffix && <span aria-hidden="true" className="text-sm text-ink-muted">{suffix}</span>}
    </div>
  );
});

/** A £ amount box, the £ shown inside before the figure (the facts boards, FAT-186). */
export const MoneyInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function MoneyInput(props, ref) {
  return <AffixInput ref={ref} prefix="£" {...props} />;
});

/** A percentage box, the % shown inside after the figure (the facts boards, FAT-187). */
export const PercentInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function PercentInput(props, ref) {
  return <AffixInput ref={ref} suffix="%" {...props} />;
});
