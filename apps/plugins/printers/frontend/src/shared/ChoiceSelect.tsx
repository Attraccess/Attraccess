import type { ReactNode } from 'react';
import { Description, Label, ListBox, Select } from '@heroui/react';
import { ColorDot } from './ColorDot';

/** A field with its name on the left; what is said about it goes below both. */
export const FIELD_ROW =
  'pr:grid pr:grid-cols-[minmax(0,1fr)_8.5rem] pr:items-center pr:gap-x-3 pr:[&>[slot=description]]:col-span-2 pr:[&>[slot=errorMessage]]:col-span-2';

export function ChoiceSelect({
  label,
  value,
  options,
  onChange,
  description,
  isDisabled,
  dataCy,
  variant,
  isRow,
}: {
  label: ReactNode;
  value: string;
  options: { value: string; label: string; color?: string | null }[];
  onChange: (value: string) => void;
  description?: string;
  isDisabled?: boolean;
  dataCy?: string;
  variant?: 'primary' | 'secondary';
  /** The name stands beside the field, not above it. */
  isRow?: boolean;
}) {
  return (
    <Select
      fullWidth
      variant={variant}
      isDisabled={isDisabled}
      selectedKey={value}
      onSelectionChange={(key) => onChange(String(key))}
      data-cy={dataCy}
      className={isRow ? FIELD_ROW : undefined}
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
