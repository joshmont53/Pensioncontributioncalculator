import { useEffect, useState, type FormEvent } from 'react';
import {
  CaseCloneSchema, CaseUpdateSchema, EDITABLE_CASE_STATUSES, taxYearLabel, taxYearOf,
  type Case, type CaseStatus,
} from '@calc/core/cashflow';
import { Button } from '../../components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '../../components/ui/dialog';
import { Input } from '../../components/ui/input';
import { Textarea } from '../../components/ui/textarea';
import { suggestCloneName, taxYearChoices } from '../cases';
import { toRepositoryError } from '../data/errors';
import { todayIso } from '../format';
import { fieldErrors, invalid } from '../formHelpers';
import { CASE_STATUS_LABELS } from '../labels';
import { Field, NativeSelect } from './form';

export type CaseFormMode = 'create' | 'edit' | 'clone';

export interface CaseFormValues {
  name: string;
  valuationDate: string;
  startTaxYear: number;
  status: CaseStatus;
  notes: string | null;
}

type Fields = { name: string; valuationDate: string; startTaxYear: string; status: CaseStatus; notes: string };
type Errors = Partial<Record<keyof Fields, string>>;

const safeTaxYearOf = (date: string): number | null => {
  try {
    return taxYearOf(date);
  } catch {
    return null;
  }
};

function initial(mode: CaseFormMode, c?: Case): Fields {
  if (mode === 'edit' && c) {
    return { name: c.name, valuationDate: c.valuationDate, startTaxYear: String(c.startTaxYear), status: c.status, notes: c.notes ?? '' };
  }
  const today = todayIso();
  return {
    name: mode === 'clone' && c ? suggestCloneName(c.name) : `Model ${today.slice(0, 4)}`,
    valuationDate: today,
    startTaxYear: String(taxYearOf(today)),
    status: 'draft',
    notes: '',
  };
}

const TEXT: Record<CaseFormMode, { title: (c?: Case) => string; description: string; submit: string }> = {
  create: {
    title: () => 'New case',
    description: 'A case is a dated fact-find, e.g. “Model 2026”. It starts with a Base scenario.',
    submit: 'Create case',
  },
  edit: { title: (c) => `Edit ${c?.name ?? 'case'}`, description: 'The case’s name, dates and status.', submit: 'Save changes' },
  clone: {
    title: (c) => `Clone ${c?.name ?? 'case'}`,
    description:
      'Copies the case and its current scenarios into a new draft case. The original is not changed, now or later.',
    submit: 'Clone case',
  },
};

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: CaseFormMode;
  /** The case being edited, or the source of a clone. */
  caseRecord?: Case;
  /** Saves; throw to show the error and keep the dialog open. */
  onSave: (values: CaseFormValues) => Promise<void>;
}

/** Create, edit or clone a case. The first projected tax year follows the valuation date unless changed. */
export function CaseFormDialog({ open, onOpenChange, mode, caseRecord, onSave }: Props) {
  const [fields, setFields] = useState<Fields>(() => initial(mode, caseRecord));
  const [yearTouched, setYearTouched] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setFields(initial(mode, caseRecord));
      setYearTouched(mode === 'edit');
      setErrors({});
      setError(null);
    }
  }, [open, mode, caseRecord]);

  const setValuationDate = (valuationDate: string) =>
    setFields((f) => {
      const suggested = safeTaxYearOf(valuationDate);
      return { ...f, valuationDate, startTaxYear: !yearTouched && suggested !== null ? String(suggested) : f.startTaxYear };
    });

  const around = safeTaxYearOf(fields.valuationDate) ?? taxYearOf(todayIso());
  const years = taxYearChoices(around);
  if (fields.startTaxYear && !years.includes(Number(fields.startTaxYear))) years.push(Number(fields.startTaxYear));
  years.sort((a, b) => a - b);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const base = { name: fields.name, valuationDate: fields.valuationDate, startTaxYear: Number(fields.startTaxYear) };
    // Create and clone share the same fields (notes are free text and can't fail);
    // the repository validates again with the full schema before saving.
    const parsed =
      mode === 'edit'
        ? CaseUpdateSchema.safeParse({ ...base, status: fields.status, notes: fields.notes })
        : CaseCloneSchema.safeParse(base);
    if (!parsed.success) {
      setErrors(fieldErrors<keyof Fields>(parsed.error.issues));
      return;
    }
    setErrors({});
    setError(null);
    setSaving(true);
    try {
      const v = parsed.data as Partial<CaseFormValues>;
      await onSave({
        name: v.name!,
        valuationDate: v.valuationDate!,
        startTaxYear: v.startTaxYear!,
        status: fields.status,
        notes: fields.notes.trim() || null,
      });
      onOpenChange(false);
    } catch (err) {
      setError(toRepositoryError(err).message);
    } finally {
      setSaving(false);
    }
  }

  const text = TEXT[mode];
  const set = (k: keyof Fields) => (e: { target: { value: string } }) => setFields((f) => ({ ...f, [k]: e.target.value }));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={submit} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>{text.title(caseRecord)}</DialogTitle>
            <DialogDescription>{text.description}</DialogDescription>
          </DialogHeader>

          <Field id="case-name" label="Case name" error={errors.name}>
            <Input id="case-name" value={fields.name} onChange={set('name')} autoFocus {...invalid('case-name', errors.name)} />
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="case-valuation-date" label="Valuation date" error={errors.valuationDate} hint="The date the values are as at.">
              <Input
                id="case-valuation-date"
                type="date"
                value={fields.valuationDate}
                onChange={(e) => setValuationDate(e.target.value)}
                {...invalid('case-valuation-date', errors.valuationDate)}
              />
            </Field>
            <Field id="case-start-year" label="First projected tax year" error={errors.startTaxYear} hint="Suggested from the valuation date.">
              <NativeSelect
                id="case-start-year"
                value={fields.startTaxYear}
                onChange={(e) => {
                  setYearTouched(true);
                  set('startTaxYear')(e);
                }}
                {...invalid('case-start-year', errors.startTaxYear)}
              >
                {years.map((y) => (
                  <option key={y} value={y}>
                    {taxYearLabel(y)}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          </div>

          {mode === 'edit' && (
            <Field id="case-status" label="Status">
              <NativeSelect id="case-status" value={fields.status} onChange={set('status')}>
                {EDITABLE_CASE_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {CASE_STATUS_LABELS[s]}
                  </option>
                ))}
                {!(EDITABLE_CASE_STATUSES as readonly string[]).includes(fields.status) && (
                  <option value={fields.status}>{fields.status}</option>
                )}
              </NativeSelect>
            </Field>
          )}

          {mode !== 'clone' && (
            <Field id="case-notes" label="Notes (optional)">
              <Textarea id="case-notes" value={fields.notes} onChange={set('notes')} rows={2} />
            </Field>
          )}

          {error && (
            <p role="alert" className="text-sm text-red-700">
              {error}
            </p>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Saving…' : text.submit}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
