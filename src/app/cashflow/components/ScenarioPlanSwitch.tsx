import { Label, Switch } from '../../kit';

/** The open scenario, for a plan form: plans added while it's open can belong to it (FAT-172). */
export interface ScenarioPlanTarget {
  id: string;
  name: string;
}

interface Props {
  id: string;
  scenario: ScenarioPlanTarget;
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** Editing: whether a plan belongs to a scenario can't change. */
  readOnly?: boolean;
}

/**
 * "A new plan in the open scenario ({name})", worded as the FactPensions board (FAT-187): ticked, the plan starts at
 * nil and only that scenario sees it; its money comes from transfers.
 */
export function ScenarioPlanSwitch({ id, scenario, checked, onChange, readOnly = false }: Props) {
  return (
    <div>
      <div className="flex items-start gap-2.5">
        <Switch id={id} checked={checked} onCheckedChange={onChange} disabled={readOnly} />
        <Label htmlFor={id} className="text-[13.5px] font-normal leading-snug text-ink">
          A new plan in the open scenario ({scenario.name}): it starts at nil and its money comes from transfers
        </Label>
      </div>
      <p className="mt-1 text-xs text-ink-muted">Only that scenario sees it. Can’t be changed after saving.</p>
    </div>
  );
}
