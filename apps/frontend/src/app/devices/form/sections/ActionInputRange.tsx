import { NumberInput } from '../fields/NumberInput';
import { TextInput } from '../fields/TextInput';
import type { DraftArgument } from '../model/draft';
import { useFormTranslations } from '../useFormTranslations';

interface ActionInputRangeProps {
  path: string;
  input: DraftArgument;
  onChange: (patch: Partial<DraftArgument>) => void;
}

/** The limits of a number or duration. */
export function ActionInputRange({ path, input, onChange }: Readonly<ActionInputRangeProps>) {
  const { t } = useFormTranslations();
  const { type, min, max, step, unit } = input;
  if (type !== 'number' && type !== 'duration') return null;
  const isInteger = type === 'duration';
  return (
    <>
      <NumberInput
        path={`${path}.min`}
        label={t('inputs.min')}
        value={min}
        isInteger={isInteger}
        onChange={(next) => onChange({ min: next })}
      />
      <NumberInput
        path={`${path}.max`}
        label={t('inputs.max')}
        value={max}
        isInteger={isInteger}
        onChange={(next) => onChange({ max: next })}
      />
      {type === 'number' && (
        <>
          <NumberInput
            path={`${path}.step`}
            label={t('inputs.step')}
            value={step}
            onChange={(next) => onChange({ step: next })}
          />
          <TextInput
            path={`${path}.unit`}
            label={t('inputs.unit')}
            value={unit}
            onChange={(next) => onChange({ unit: next })}
          />
        </>
      )}
    </>
  );
}
