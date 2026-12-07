import { Description, Label, Slider } from '@heroui/react';
import type { ReactNode } from 'react';
import type { PropertyViewProps } from '../ScalarPropertyInputs';

export interface SliderPropertyInputProps<TValue> extends PropertyViewProps<TValue> {
  minValue: number;
  maxValue: number;
  step: number;
  formatValue: (value: number) => string;
  /** Shown under the track, e.g. a warm/cold hint. */
  hint?: ReactNode;
}

/** A numeric property as a slider; the base of the `slider`, `position` and `colorTemperature` control kinds. */
export function SliderPropertyInput<TValue>(props: SliderPropertyInputProps<TValue>) {
  const { schema, value, hideLabel, label, description, onChange, minValue, maxValue, step, formatValue, hint } = props;
  const fallback = typeof schema.default === 'number' ? schema.default : minValue;
  const current = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  return (
    <div className="flex flex-col gap-1 w-full">
      <Slider
        className="w-full"
        aria-label={hideLabel ? label : undefined}
        minValue={minValue}
        maxValue={maxValue}
        step={step}
        value={Math.min(maxValue, Math.max(minValue, current))}
        isDisabled={schema.readOnly}
        onChange={(next) => onChange((Array.isArray(next) ? next[0] : next) as TValue)}
      >
        {!hideLabel && <Label>{label}</Label>}
        <Slider.Output>{formatValue(current)}</Slider.Output>
        <Slider.Track>
          <Slider.Fill />
          <Slider.Thumb aria-label={label} />
        </Slider.Track>
      </Slider>
      {hint}
      {description && <Description className="whitespace-pre-wrap">{description}</Description>}
    </div>
  );
}
