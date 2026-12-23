import {
  FieldError,
  NumberField,
  NumberFieldDecrementButton,
  NumberFieldGroup,
  NumberFieldIncrementButton,
  NumberFieldInput,
} from '@heroui/react';
import { useId } from 'react';
import { SettingsRow } from './SettingsRow';

interface SettingsNumberRowProps {
  label: string;
  hint: string;
  /** NaN while the field is empty. */
  value: number;
  maxValue: number;
  /** Why the value cannot be saved; shown under the field. */
  error?: string | null;
  isDisabled?: boolean;
  onChange: (value: number) => void;
}

/** A setting that is one number, from zero up to `maxValue`. A higher lower limit is the caller's `error` to report. */
export function SettingsNumberRow({
  label,
  hint,
  value,
  maxValue,
  error,
  isDisabled,
  onChange,
}: Readonly<SettingsNumberRowProps>) {
  const hintId = useId();
  return (
    <SettingsRow label={label} hint={hint} hintId={hintId}>
      <NumberField
        aria-label={label}
        aria-describedby={hintId}
        value={value}
        minValue={0}
        maxValue={maxValue}
        isDisabled={isDisabled}
        isInvalid={Boolean(error)}
        validationBehavior="aria"
        onChange={onChange}
      >
        <NumberFieldGroup>
          <NumberFieldDecrementButton>-</NumberFieldDecrementButton>
          <NumberFieldInput />
          <NumberFieldIncrementButton>+</NumberFieldIncrementButton>
        </NumberFieldGroup>
        <FieldError>{error}</FieldError>
      </NumberField>
    </SettingsRow>
  );
}
