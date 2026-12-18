import { Description, FieldError, Label, NumberField, NumberFieldGroup, NumberFieldInput } from '@heroui/react';
import { useDeviceForm } from '../DeviceFormContext';

// Factors and steps may be small, and nothing a device sends should be rounded while it is entered.
const FORMAT: Intl.NumberFormatOptions = { maximumFractionDigits: 10, useGrouping: false };

interface NumberInputProps {
  path: string;
  label: string;
  /** Null while the field is empty. */
  value: number | null;
  onChange: (value: number | null) => void;
  description?: string;
  minValue?: number;
  isInteger?: boolean;
}

export function NumberInput(props: Readonly<NumberInputProps>) {
  const { path, label, value, onChange, description, minValue, isInteger } = props;
  const { issueAt, clearIssue } = useDeviceForm();
  const issue = issueAt(path);
  return (
    <NumberField
      variant="secondary"
      className="w-full min-w-0"
      value={value ?? NaN}
      minValue={minValue}
      formatOptions={isInteger ? { ...FORMAT, maximumFractionDigits: 0 } : FORMAT}
      isInvalid={issue !== undefined}
      validationBehavior="aria"
      onChange={(next) => {
        clearIssue(path);
        onChange(Number.isNaN(next) ? null : next);
      }}
    >
      <Label>{label}</Label>
      <NumberFieldGroup>
        <NumberFieldInput data-cy={`device-field-${path}`} />
      </NumberFieldGroup>
      {description && <Description>{description}</Description>}
      {issue && <FieldError>{issue}</FieldError>}
    </NumberField>
  );
}
