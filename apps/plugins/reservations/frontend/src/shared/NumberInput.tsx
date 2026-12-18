import {
  Description,
  FieldError,
  Label,
  NumberField,
  NumberFieldDecrementButton,
  NumberFieldGroup,
  NumberFieldIncrementButton,
  NumberFieldInput,
} from '@heroui/react';
import type { ReactNode } from 'react';

/** The whole number typed so far, or null while the text is not one (empty, a lone minus sign, decimals). */
const typedNumber = (text: string): number | null => (/^-?\d+$/.test(text.trim()) ? Number(text) : null);

/** Grouped digits ("1,440") would not read as a typed number, and regrouping while typing garbles the text. */
const NO_GROUPING: Intl.NumberFormatOptions = { useGrouping: false };

/**
 * A whole-number field. HeroUI's `NumberField` reports a typed value only on blur or Enter, so a Save button that waits
 * for changes would swallow the first press after typing (it only blurs the field). The typed number is therefore
 * passed on while typing as well.
 */
export function NumberInput(props: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  description?: ReactNode;
  /** Shown instead of the description while set. HeroUI hides the description of invalid fields. */
  errorMessage?: ReactNode;
  'data-cy'?: string;
}) {
  const { label, value, onChange, min, max, step, description, errorMessage } = props;
  return (
    <NumberField
      value={Number.isFinite(value) ? value : undefined}
      onChange={onChange}
      minValue={min}
      maxValue={max}
      step={step}
      formatOptions={NO_GROUPING}
      isInvalid={Boolean(errorMessage)}
      data-cy={props['data-cy']}
    >
      <Label>{label}</Label>
      <NumberFieldGroup>
        <NumberFieldDecrementButton>-</NumberFieldDecrementButton>
        <NumberFieldInput
          onInput={(event) => {
            const typed = typedNumber(event.currentTarget.value);
            if (typed !== null && typed !== value) onChange(typed);
          }}
        />
        <NumberFieldIncrementButton>+</NumberFieldIncrementButton>
      </NumberFieldGroup>
      {description && <Description>{description}</Description>}
      <FieldError>{errorMessage}</FieldError>
    </NumberField>
  );
}
