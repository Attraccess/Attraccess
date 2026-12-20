import { Chip } from '@heroui/react';

/** The steps of a wizard in a row, the current one highlighted. Not clickable: the buttons below move. */
export function WizardSteps({
  labels,
  current,
  description,
}: Readonly<{ labels: string[]; current: number; description: string }>) {
  return (
    <nav aria-label={description} className="flex flex-wrap items-center gap-2" data-cy="mqtt-wizard-steps">
      <span className="sr-only">{description}</span>
      {labels.map((label, index) => (
        <Chip
          key={label}
          color={index === current ? 'accent' : 'default'}
          variant={index === current ? 'primary' : 'soft'}
          aria-current={index === current ? 'step' : undefined}
        >
          {index + 1}. {label}
        </Chip>
      ))}
    </nav>
  );
}
