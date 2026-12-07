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
export function Field({ id, label, error, hint, children }: { id: string; label: string; error?: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id} className="text-ink">{label}</Label>
      {children}
      {hint && !error && <p className="text-xs text-ink-muted">{hint}</p>}
      {error && <p id={`${id}-error`} className="text-sm text-danger">{error}</p>}
    </div>
  );
}
