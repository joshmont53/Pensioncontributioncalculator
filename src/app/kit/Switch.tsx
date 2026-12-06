import type { ComponentProps } from 'react';
import { Switch as BaseSwitch } from '../components/ui/switch';
import { cn } from '../components/ui/utils';

/** On/off switch in the brand colour. Pair it with a <Label>. */
export function Switch({ className, ...props }: ComponentProps<typeof BaseSwitch>) {
  return <BaseSwitch className={cn('data-[state=checked]:bg-brand', className)} {...props} />;
}
