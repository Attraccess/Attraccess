import { Description, Label, ListBox, Select } from '@heroui/react';

export function ChoiceSelect({
  label,
  value,
  options,
  onChange,
  description,
  dataCy,
}: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
  description?: string;
  dataCy?: string;
}) {
  return (
    <Select fullWidth selectedKey={value} onSelectionChange={(key) => onChange(String(key))} data-cy={dataCy}>
      <Label>{label}</Label>
      <Select.Trigger>
        <Select.Value />
        <Select.Indicator />
      </Select.Trigger>
      {description && <Description>{description}</Description>}
      <Select.Popover>
        <ListBox>
          {options.map((option) => (
            <ListBox.Item key={option.value} id={option.value} textValue={option.label}>
              {option.label}
              <ListBox.ItemIndicator />
            </ListBox.Item>
          ))}
        </ListBox>
      </Select.Popover>
    </Select>
  );
}
