import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  canBeWasting, OTHER_ASSET_KIND_LABELS, OTHER_ASSET_KINDS, OtherAssetSaveSchema, type OtherAsset, type OtherAssetKind, type OtherAssetSave, type Person,
} from '@calc/core/cashflow';
import { ChoiceField, Label, PanelSection, Switch } from '../../kit';
import { toRepositoryError } from '../data/errors';
import { fieldErrors } from '../formHelpers';
import { parseMoney, parsePercent, percentInput } from '../incomes';
import { JOINT, OwnershipFields } from './OwnershipFields';
import { PanelInput, type BoxKind } from './panelFields';

type Fields = {
  name: string;
  kind: OtherAssetKind;
  value: string;
  valueAsAt: string;
  growthRate: string;
  /** Off: held at today's value. */
  projectValue: boolean;
  baseCost: string;
  isWasting: boolean;
  businessRelief: boolean;
  /** A person's id, or JOINT for the first two clients. */
  owner: string;
  /** The first client's share when joint, %. */
  firstShare: string;
};
/** A new asset's starting fields, from the Add asset page's product (FAT-107). */
export type OtherAssetPreset = Partial<Fields>;
type ErrorKey = keyof OtherAssetSave | 'firstShare';
type Errors = Partial<Record<ErrorKey, string>>;

const moneyText = (n: number | null | undefined) => (n == null ? '' : String(n));

function fromRecord(a: OtherAsset | undefined, people: Person[], valuationDate: string): Fields {
  const joint = (a?.owners.length ?? 0) > 1;
  const first = joint ? a!.owners.find((o) => o.personId === people[0]?.id) : undefined;
  return {
    name: a?.name ?? '',
    kind: a?.kind ?? 'other_asset',
    value: moneyText(a?.value),
    valueAsAt: a?.valueAsAt ?? valuationDate,
    growthRate: percentInput(a?.growthRate ?? null),
    projectValue: a?.projectValue ?? false,
    baseCost: moneyText(a?.baseCost),
    isWasting: a?.isWasting ?? false,
    businessRelief: a?.businessRelief ?? false,
    owner: joint ? JOINT : a?.owners[0]?.personId ?? (people.length === 1 ? people[0].id : ''),
    firstShare: first ? percentInput(first.share) : '50',
  };
}

/** Form values → what is saved. Switches that don't apply to the category are saved off. */
function toSave(f: Fields, people: Person[], caseId: string, clientId: string, notes: string | null): OtherAssetSave {
  const share = parsePercent(f.firstShare);
  const owners = f.owner === JOINT
    ? [{ personId: people[0].id, share: share as number }, { personId: people[1].id, share: 1 - (share as number) }]
    : f.owner ? [{ personId: f.owner, share: 1 }] : [];
  return {
    caseId, clientId,
    kind: f.kind,
    name: f.name,
    value: parseMoney(f.value) as number,
    valueAsAt: f.valueAsAt,
    growthRate: parsePercent(f.growthRate) ?? null,
    projectValue: f.projectValue,
    baseCost: parseMoney(f.baseCost) ?? null,
    isWasting: canBeWasting(f.kind) && f.isWasting,
    businessRelief: f.kind === 'business' && f.businessRelief,
    owners,
    notes,
  };
}

function Toggle({ id, label, hint, checked, onChange, error }: { id: string; label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void; error?: string }) {
  return (
    <div className="sm:col-span-2">
      <div className="flex items-start gap-2.5">
        <Switch id={id} checked={checked} onCheckedChange={onChange} />
        <Label htmlFor={id} className="text-[13.5px] font-normal leading-snug text-ink">{label}</Label>
      </div>
      {hint && <p className="mt-1 text-xs text-ink-muted">{hint}</p>}
      {error && <p role="alert" className="mt-1 text-sm text-danger">{error}</p>}
    </div>
  );
}

interface Props {
  /** The record panel's (or the Add asset page's) Save submits this form. */
  formId: string;
  caseId: string;
  clientId: string;
  valuationDate: string;
  /** Clients who can own it; joint ownership is between the first two. */
  people: Person[];
  record?: OtherAsset;
  onSave: (values: OtherAssetSave) => Promise<void>;
  onDone: () => void;
  label: string;
  /** A new asset's starting fields. */
  preset?: OtherAssetPreset;
  /** Told the values as they're typed, unchecked (the Add asset page's live preview). */
  onChange?: (values: OtherAssetSave) => void;
}

/**
 * Add or edit a business, car, art and collectables, or something else (FAT-107, board AddAsset "other"). Held at
 * today's value unless "Project its value" is on. The base cost and the wasting-asset switch are for capital gains
 * tax on a sale (rulings, 13 December 2026): a car is always exempt; art has the chattels exemption.
 */
export function OtherAssetForm({ formId, caseId, clientId, valuationDate, people, record, onSave, onDone, label, preset, onChange }: Props) {
  const [fields, setFields] = useState<Fields>(() => ({ ...fromRecord(record, people, valuationDate), ...(record ? {} : preset) }));
  const [errors, setErrors] = useState<Errors>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const changed = useRef(onChange);
  changed.current = onChange;
  useEffect(() => {
    if (!changed.current) return;
    changed.current(toSave(fields, people, caseId, clientId, record?.notes ?? null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fields]);

  const set = <K extends keyof Fields>(k: K, v: Fields[K]) => setFields((f) => ({ ...f, [k]: v }));
  const input = (id: string, k: keyof Fields & ErrorKey, lab: string, kind: BoxKind, opts: { optional?: boolean; hint?: string; placeholder?: string } = {}) => (
    <PanelInput id={id} label={lab} kind={kind} value={fields[k] as string} onChange={(v) => set(k, v as never)} error={errors[k]} {...opts} />
  );
  const joint = fields.owner === JOINT;
  const business = fields.kind === 'business';
  const growthHint = fields.projectValue && business ? 'Negative for things that lose value. Blank: the business growth setting.' : 'Negative for things that lose value';

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    const errs: Errors = {};
    const share = parsePercent(fields.firstShare);
    if (joint && (share == null || Number.isNaN(share) || share <= 0 || share >= 1)) errs.firstShare = 'Enter a share between 0% and 100%';
    const values = toSave({ ...fields, firstShare: errs.firstShare ? '50' : fields.firstShare }, people, caseId, clientId, record?.notes ?? null);
    const parsed = OtherAssetSaveSchema.safeParse(values);
    Object.assign(errs, parsed.success ? {} : fieldErrors<ErrorKey>(parsed.error.issues));
    if (!fields.owner) errs.owners = 'Choose who owns it';
    setErrors(errs);
    if (Object.keys(errs).length > 0) return;
    setError(null);
    setSaving(true);
    try {
      await onSave(values);
      onDone();
    } catch (err) {
      setError(toRepositoryError(err).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form id={formId} aria-label={label} noValidate onSubmit={submit}>
      <PanelSection title="The asset">
        <div className="grid gap-3.5 sm:grid-cols-2">
          {input('other-name', 'name', 'Name', 'text')}
          <div className="sm:col-span-2">
            <ChoiceField
              id="other-category" label="Category" error={errors.kind}
              options={OTHER_ASSET_KINDS.map((k) => ({ value: k, label: OTHER_ASSET_KIND_LABELS[k] }))} value={fields.kind}
              onChange={(v: OtherAssetKind) => set('kind', v)}
            />
          </div>
          {input('other-value', 'value', 'Value', 'money')}
          {input('other-as-at', 'valueAsAt', 'Valued at', 'date')}
          {input('other-growth', 'growthRate', 'Growth a year', 'pct', { optional: true, hint: growthHint })}
          <Toggle id="other-project" label="Project its value" hint="Off: held at today’s value" checked={fields.projectValue} onChange={(v) => set('projectValue', v)} error={errors.projectValue} />
          {input('other-base-cost', 'baseCost', 'Base cost', 'money', {
            optional: true,
            hint: fields.kind === 'car' ? 'A car is exempt from capital gains tax.' : 'For capital gains tax. Blank: no gain is worked out on a sale.',
          })}
          {canBeWasting(fields.kind) && (
            <Toggle
              id="other-wasting" label="A wasting asset (a life of 50 years or less)" hint="No capital gains tax on a sale."
              checked={fields.isWasting} onChange={(v) => set('isWasting', v)} error={errors.isWasting}
            />
          )}
        </div>
      </PanelSection>

      <PanelSection title="Ownership and inheritance tax">
        <OwnershipFields
          idPrefix="other" people={people} owner={fields.owner} onOwner={(v) => set('owner', v)} allowJoint
          share={fields.firstShare} onShare={(v) => set('firstShare', v)} errors={errors}
        />
        {business && (
          <div className="mt-3.5 grid sm:grid-cols-2">
            <Toggle id="other-business-relief" label="Business relief applies" checked={fields.businessRelief} onChange={(v) => set('businessRelief', v)} error={errors.businessRelief} />
          </div>
        )}
      </PanelSection>

      {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
    </form>
  );
}
