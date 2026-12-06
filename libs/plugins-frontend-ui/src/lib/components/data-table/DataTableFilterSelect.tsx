// A dropdown filter in a data table's toolbar
// FEATURE: every table filters with the same labelled dropdowns next to its search field
import {
  Label,
  ListBox,
  ListBoxItem,
  Select,
  SelectIndicator,
  SelectPopover,
  SelectTrigger,
  SelectValue,
} from '@heroui/react';
import type { DataTableSelectFilter } from './types';

interface DataTableFilterSelectProps {
  filter: DataTableSelectFilter<never>;
  value: string;
  onChange: (value: string) => void;
}

export function DataTableFilterSelect({ filter, value, onChange }: Readonly<DataTableFilterSelectProps>) {
  // A value outside the options (e.g. an id from a shared link) still shows as itself.
  const options = filter.options.some((option) => option.value === value)
    ? filter.options
    : [...filter.options, { value, label: value }];
  return (
    <Select
      value={value}
      onChange={(key) => onChange(String(key))}
      variant="secondary"
      className="w-full sm:w-auto sm:min-w-48"
      data-cy={filter['data-cy']}
    >
      <Label>{filter.label}</Label>
      <SelectTrigger>
        <SelectValue />
        <SelectIndicator />
      </SelectTrigger>
      <SelectPopover>
        <ListBox>
          {options.map((option) => (
            <ListBoxItem
              key={option.value}
              id={option.value}
              textValue={option.label}
              data-cy={filter['data-cy'] ? `${filter['data-cy']}-${option.value}` : undefined}
            >
              {option.label}
            </ListBoxItem>
          ))}
        </ListBox>
      </SelectPopover>
    </Select>
  );
}
