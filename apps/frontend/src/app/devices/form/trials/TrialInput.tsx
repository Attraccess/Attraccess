import type { DraftArgument } from '../model/draft';
import { NumberInput } from '../fields/NumberInput';
import { SelectInput } from '../fields/SelectInput';
import { TextInput } from '../fields/TextInput';
import { useFormTranslations } from '../useFormTranslations';
import { valueOf, type TrialValue } from './trialValues';

interface TrialInputProps {
  input: DraftArgument;
  /** Undefined until something was entered. */
  value: TrialValue | undefined;
  onChange: (value: TrialValue) => void;
}

/** Asks for one input of an action that is tried out. The API reports its issues as `arguments.<key>`. */
export function TrialInput({ input, value: entered, onChange }: Readonly<TrialInputProps>) {
  const { t } = useFormTranslations();
  const { key, name, type, unit, options, multiline } = input;
  const value = valueOf(input, entered);
  const field = { path: `arguments.${key}`, label: (name || key) + (unit && type === 'number' ? ` (${unit})` : '') };

  if (type === 'number' || type === 'duration') {
    return (
      <NumberInput {...field} value={value as number | null} isInteger={type === 'duration'} onChange={onChange} />
    );
  }
  if (type === 'boolean') {
    return (
      <SelectInput
        {...field}
        value={value === null ? undefined : value ? 'yes' : 'no'}
        items={(['yes', 'no'] as const).map((choice) => ({ key: choice, label: t(`inputs.${choice}`) }))}
        onChange={(choice) => onChange(choice === 'yes')}
      />
    );
  }
  if (type === 'choice') {
    return (
      <SelectInput
        {...field}
        value={String(value ?? '')}
        items={options.map((option) => ({ key: option.value, label: option.name || option.value }))}
        onChange={onChange}
      />
    );
  }
  return <TextInput {...field} value={String(value ?? '')} isMultiline={multiline} onChange={onChange} />;
}
