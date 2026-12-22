import { ToggleButton, ToggleButtonGroup } from '@heroui/react';

interface Props<T extends string> {
  'aria-label': string;
  value: T;
  options: readonly { key: T; label: string }[];
  onChange: (value: T) => void;
  'data-cy'?: string;
}

/** A single choice among a few options, as joined toggle buttons (view, layout, scope). */
export function ChoiceGroup<T extends string>({ value, options, onChange, ...rest }: Readonly<Props<T>>) {
  return (
    <ToggleButtonGroup
      aria-label={rest['aria-label']}
      size="sm"
      selectionMode="single"
      disallowEmptySelection
      selectedKeys={[value]}
      onSelectionChange={(keys) => {
        const next = [...keys][0] as T | undefined;
        if (next) onChange(next);
      }}
      data-cy={rest['data-cy']}
    >
      {options.map((option) => (
        <ToggleButton key={option.key} id={option.key} data-cy={rest['data-cy'] && `${rest['data-cy']}-${option.key}`}>
          {option.label}
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  );
}
