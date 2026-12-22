import { Description, Label, Slider } from '@heroui/react';
import { useId, type ReactNode } from 'react';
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
  const descriptionId = useId();
  return (
    <div className="flex flex-col gap-1 w-full">
      {/* A slider has no input a label could focus: the slider is named by `aria-label`. */}
      {!hideLabel && <Label>{label}</Label>}
      {description && (
        <Description id={descriptionId} className="whitespace-pre-wrap">
          {description}
        </Description>
      )}
      <Slider
        className="w-full"
        aria-label={label}
        minValue={minValue}
        maxValue={maxValue}
        step={step}
        value={Math.min(maxValue, Math.max(minValue, current))}
        isDisabled={schema.readOnly}
        onChange={(next) => onChange((Array.isArray(next) ? next[0] : next) as TValue)}
      >
        <Slider.Output>{formatValue(current)}</Slider.Output>
        <Slider.Track>
          <Slider.Fill />
          {/* The thumb takes its name from the slider; the help above describes it. */}
          <Slider.Thumb aria-describedby={description ? descriptionId : undefined} />
        </Slider.Track>
      </Slider>
      {hint}
    </div>
  );
}
