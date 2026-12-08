import type { PropertyViewProps } from '../ScalarPropertyInputs';
import { SliderPropertyInput } from './SliderPropertyInput';

/** `controlKind: 'colorTemperature'`: a colour temperature in kelvin, warm on the left, cold on the right. */
export function ColorTemperaturePropertyInput<TValue>(props: PropertyViewProps<TValue>) {
  const { schema, tNodeTranslations: t } = props;
  return (
    <SliderPropertyInput
      {...props}
      minValue={schema.minimum ?? 2000}
      maxValue={schema.maximum ?? 6500}
      step={schema.multipleOf ?? 1}
      formatValue={(value) => `${Math.round(value)} K`}
      hint={
        <div className="flex justify-between text-xs text-default-500" aria-hidden="true">
          <span>{t('nodes.genericConfig.colorTemperature.warm')}</span>
          <span>{t('nodes.genericConfig.colorTemperature.cold')}</span>
        </div>
      }
    />
  );
}
