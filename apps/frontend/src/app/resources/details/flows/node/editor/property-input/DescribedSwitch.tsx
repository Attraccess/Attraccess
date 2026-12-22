import { Description, Label } from '@heroui/react';
import { LabeledSwitch } from '@attraccess/plugins-frontend-ui';
import type { ReactNode } from 'react';
import { useDetachedFieldLabel } from './useDetachedFieldLabel';

/** Label, help, then the switch: the help is read before the choice is made, and announced with the switch. */
export function DescribedSwitch({
  isSelected,
  onChange,
  label,
  hideLabel,
  description,
}: Readonly<{
  isSelected: boolean;
  onChange: (value: boolean) => void;
  label: string;
  hideLabel?: boolean;
  description: ReactNode;
}>) {
  const a11y = useDetachedFieldLabel({ label, hideLabel, hasDescription: true });
  return (
    <div className="flex flex-col gap-1">
      {!hideLabel && <Label {...a11y.labelProps}>{label}</Label>}
      <Description {...a11y.descriptionProps} className="block whitespace-pre-wrap">
        {description}
      </Description>
      <LabeledSwitch isSelected={isSelected} onChange={onChange} {...a11y.fieldProps} {...a11y.inputProps} />
    </div>
  );
}
