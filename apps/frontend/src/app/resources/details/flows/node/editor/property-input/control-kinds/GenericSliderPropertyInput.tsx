import type { PropertyViewProps } from '../ScalarPropertyInputs';
import { SliderPropertyInput } from './SliderPropertyInput';

/** `controlKind: 'slider'`: `minimum` to `maximum` in steps of `multipleOf`, the value shown with `unit`. */
export function GenericSliderPropertyInput<TValue>(props: PropertyViewProps<TValue>) {
  const { schema } = props;
  const minValue = schema.minimum ?? 0;
  return (
    <SliderPropertyInput
      {...props}
      minValue={minValue}
      maxValue={schema.maximum ?? Math.max(minValue, 100)}
      step={schema.multipleOf ?? 1}
      formatValue={(value) => (schema.unit ? `${value} ${schema.unit}` : String(value))}
    />
  );
}
