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

/** "A new plan in {scenario}": ticked, the plan starts at nil and only that scenario sees it; its money comes from transfers. */
export function ScenarioPlanSwitch({ id, scenario, checked, onChange, readOnly = false }: Props) {
  return (
    <div className="flex items-start gap-3">
      <Switch id={id} checked={checked} onCheckedChange={onChange} disabled={readOnly} />
      <Label htmlFor={id}>A new plan in {scenario.name} (its money comes from transfers)</Label>
    </div>
  );
}
