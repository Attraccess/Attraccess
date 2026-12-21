import { Chip } from '@heroui/react';

interface WizardStepsProps {
  labels: string[];
  current: number;
  /** Names the list, such as "Steps"; the step heading below says which step this is. */
  label: string;
}

/** The steps of a wizard in a row, the current one highlighted. Not clickable: the buttons below move. */
export function WizardSteps({ labels, current, label }: Readonly<WizardStepsProps>) {
  return (
    <ol aria-label={label} className="flex flex-wrap items-center gap-2" data-cy="mqtt-wizard-steps">
      {labels.map((stepLabel, index) => (
        <li key={stepLabel} aria-current={index === current ? 'step' : undefined}>
          <Chip color={index === current ? 'accent' : 'default'} variant={index === current ? 'primary' : 'soft'}>
            {index + 1}. {stepLabel}
          </Chip>
        </li>
      ))}
    </ol>
  );
}
