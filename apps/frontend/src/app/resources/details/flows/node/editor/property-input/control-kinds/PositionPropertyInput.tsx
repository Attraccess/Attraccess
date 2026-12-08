import type { PropertyViewProps } from '../ScalarPropertyInputs';
import { SliderPropertyInput } from './SliderPropertyInput';

/** `controlKind: 'position'`: a 0–100 % position such as the lift or tilt of blinds. */
export function PositionPropertyInput<TValue>(props: PropertyViewProps<TValue>) {
  const { schema } = props;
  return (
    <SliderPropertyInput
      {...props}
      minValue={schema.minimum ?? 0}
      maxValue={schema.maximum ?? 100}
      step={schema.multipleOf ?? 1}
      formatValue={(value) => `${Math.round(value)} %`}
    />
  );
}
