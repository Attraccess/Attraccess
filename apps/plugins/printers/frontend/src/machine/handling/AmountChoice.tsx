import { useId } from 'react';
import { ToggleButton, ToggleButtonGroup } from '@heroui/react';

/** One of a few distances in millimetres, as joined buttons. */
export function AmountChoice({
  label,
  value,
  options,
  onChange,
  dataCy,
}: {
  label: string;
  value: number;
  options: readonly number[];
  onChange: (value: number) => void;
  dataCy: string;
}) {
  const id = useId();
  return (
    <div className="pr:flex pr:flex-wrap pr:items-center pr:gap-3">
      <span id={id} className="pr:text-sm">
        {label}
      </span>
      <ToggleButtonGroup
        aria-labelledby={id}
        selectionMode="single"
        disallowEmptySelection
        selectedKeys={[String(value)]}
        onSelectionChange={(keys) => onChange(Number([...keys][0]))}
        data-cy={dataCy}
      >
        {options.map((option) => (
          <ToggleButton key={option} id={String(option)}>
            {option} mm
          </ToggleButton>
        ))}
      </ToggleButtonGroup>
    </div>
  );
}
