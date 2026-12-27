import type { ReactNode } from 'react';
import { Description, Label, ListBox, Select } from '@heroui/react';
import { ColorDot } from './ColorDot';

export function ChoiceSelect({
  label,
  value,
  options,
  onChange,
  description,
  isDisabled,
  dataCy,
  variant,
}: {
  label: ReactNode;
  value: string;
  options: { value: string; label: string; color?: string | null }[];
  onChange: (value: string) => void;
  description?: string;
  isDisabled?: boolean;
  dataCy?: string;
  variant?: 'primary' | 'secondary';
}) {
  return (
    <Select
      fullWidth
      variant={variant}
      isDisabled={isDisabled}
      selectedKey={value}
      onSelectionChange={(key) => onChange(String(key))}
      data-cy={dataCy}
    >
      <Label>{label}</Label>
      <Select.Trigger>
        <Select.Value className="pr:flex pr:min-w-0 pr:items-center pr:gap-2" />
        <Select.Indicator />
      </Select.Trigger>
      {description && <Description>{description}</Description>}
      <Select.Popover>
        <ListBox>
          {options.map((option) => (
            <ListBox.Item key={option.value} id={option.value} textValue={option.label}>
              <ColorDot color={option.color} />
              {option.label}
              <ListBox.ItemIndicator />
            </ListBox.Item>
          ))}
        </ListBox>
      </Select.Popover>
    </Select>
  );
}
