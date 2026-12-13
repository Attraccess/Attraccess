import {
  Description,
  Label,
  NumberField,
  NumberFieldDecrementButton,
  NumberFieldGroup,
  NumberFieldIncrementButton,
  NumberFieldInput,
} from '@heroui/react';
import { useState } from 'react';
import { Select } from '../../../../../../../../components/select/index';
import type { PropertyViewProps } from '../ScalarPropertyInputs';

const DURATION_UNITS = [
  { key: 'seconds', factor: 1 },
  { key: 'minutes', factor: 60 },
  { key: 'hours', factor: 3600 },
] as const;

type DurationUnit = (typeof DURATION_UNITS)[number]['key'];

function largestEvenUnit(seconds: unknown): DurationUnit {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) return 'seconds';
  return [...DURATION_UNITS].reverse().find((unit) => seconds % unit.factor === 0)?.key ?? 'seconds';
}

function factorOf(unit: DurationUnit): number {
  return DURATION_UNITS.find((candidate) => candidate.key === unit)?.factor ?? 1;
}

/** `controlKind: 'duration'`: a number plus a seconds/minutes/hours unit; the stored value is seconds. */
export function DurationPropertyInput<TValue>(props: PropertyViewProps<TValue>) {
  const { schema, value, isRequired, hideLabel, label, description, onChange, tNodeTranslations: t } = props;
  const [unit, setUnit] = useState<DurationUnit>(() => largestEvenUnit(value));
  const factor = factorOf(unit);
  const amount = typeof value === 'number' ? value / factor : Number.NaN;

  const toSeconds = (nextAmount: number, nextFactor: number) => {
    const seconds = nextAmount * nextFactor;
    const limited = Math.min(Math.max(seconds, schema.minimum ?? 0), schema.maximum ?? Infinity);
    return schema.type === 'integer' ? Math.round(limited) : limited;
  };

  return (
    <div className="flex flex-col gap-1 w-full">
      <div className="flex items-end gap-2 w-full">
        <NumberField
          className="min-w-0 flex-1"
          isRequired={isRequired}
          isDisabled={schema.readOnly}
          aria-label={hideLabel ? label : undefined}
          value={amount}
          minValue={schema.minimum === undefined ? 0 : schema.minimum / factor}
          maxValue={schema.maximum === undefined ? undefined : schema.maximum / factor}
          onChange={(next) => {
            if (Number.isNaN(next)) {
              if (!isRequired) onChange(undefined as TValue);
              return;
            }
            onChange(toSeconds(next, factor) as TValue);
          }}
        >
          {!hideLabel && <Label>{label}</Label>}
          <NumberFieldGroup>
            <NumberFieldDecrementButton>-</NumberFieldDecrementButton>
            <NumberFieldInput />
            <NumberFieldIncrementButton>+</NumberFieldIncrementButton>
          </NumberFieldGroup>
        </NumberField>
        <Select
          // As high as the number field beside it.
          className="w-36 [&_button]:py-1.75"
          aria-label={t('nodes.genericConfig.duration.unit')}
          isDisabled={schema.readOnly}
          value={unit}
          onChange={(key) => {
            const nextUnit = key as DurationUnit;
            setUnit(nextUnit);
            // The number stays as typed and now counts in the new unit, as far as the limits allow.
            if (Number.isFinite(amount)) onChange(toSeconds(amount, factorOf(nextUnit)) as TValue);
          }}
          items={DURATION_UNITS.map((candidate) => ({
            key: candidate.key,
            label: t('nodes.genericConfig.duration.' + candidate.key),
          }))}
        />
      </div>
      {description && <Description className="block whitespace-pre-wrap">{description}</Description>}
    </div>
  );
}
