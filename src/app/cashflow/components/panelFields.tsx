import { Field, Input, MoneyInput, PercentInput } from '../../kit';
import { invalid } from '../formHelpers';

/** What a record panel's box holds, as on the facts boards: "£" before money, "%" after a rate; a month is "03/2036". */
export type BoxKind = 'text' | 'money' | 'pct' | 'date' | 'month' | 'num';

/** One labelled box in a record panel's form (FAT-187), with its hint or error under it. */
export function PanelInput({ id, label, kind, value, onChange, error, optional, hint, placeholder, disabled }: {
  id: string; label: string; kind: BoxKind; value: string; onChange: (value: string) => void;
  error?: string; optional?: boolean; hint?: string; placeholder?: string; disabled?: boolean;
}) {
  const props = { id, value, onChange: (e: { target: { value: string } }) => onChange(e.target.value), placeholder, disabled, ...invalid(id, error) };
  return (
    <Field id={id} label={label} optional={optional} error={error} hint={hint}>
      {kind === 'money' ? <MoneyInput {...props} /> : kind === 'pct' ? <PercentInput {...props} /> : (
        <Input {...props} type={kind === 'date' ? 'date' : kind === 'month' ? 'month' : 'text'} inputMode={kind === 'num' ? 'numeric' : undefined} />
      )}
    </Field>
  );
}
