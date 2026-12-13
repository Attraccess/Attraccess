import { NumberInput } from '../fields/NumberInput';
import { SelectInput } from '../fields/SelectInput';
import { TextInput } from '../fields/TextInput';
import type { DraftArgument } from '../model/draft';
import { useFormTranslations } from '../useFormTranslations';

const NONE = '-none';
const BOOLEANS = { [NONE]: null, yes: true, no: false } as const;
type BooleanKey = keyof typeof BOOLEANS;
const BOOLEAN_KEYS = Object.keys(BOOLEANS) as BooleanKey[];

interface ActionInputDefaultProps {
  path: string;
  input: DraftArgument;
  onChange: (patch: Partial<DraftArgument>) => void;
}

/** What a flow starts with for an input. */
export function ActionInputDefault({ path, input, onChange }: Readonly<ActionInputDefaultProps>) {
  const { t } = useFormTranslations();
  const { type, options, textDefault, numberDefault, booleanDefault, multiline } = input;
  const field = { path, label: t('inputs.default') };
  switch (type) {
    case 'number':
    case 'duration':
      return (
        <NumberInput
          {...field}
          value={numberDefault}
          isInteger={type === 'duration'}
          onChange={(next) => onChange({ numberDefault: next })}
        />
      );
    case 'boolean':
      return (
        <SelectInput
          {...field}
          value={BOOLEAN_KEYS.find((key) => BOOLEANS[key] === booleanDefault)}
          items={BOOLEAN_KEYS.map((key) => ({ key, label: t(key === NONE ? 'inputs.noDefault' : `inputs.${key}`) }))}
          onChange={(key) => onChange({ booleanDefault: BOOLEANS[key] })}
        />
      );
    case 'choice':
      return (
        <SelectInput
          {...field}
          value={textDefault || NONE}
          items={[
            { key: NONE, label: t('inputs.noDefault') },
            ...options
              .filter(({ value }) => value !== '')
              .map(({ value, name }) => ({ key: value, label: name || value })),
          ]}
          onChange={(key) => onChange({ textDefault: key === NONE ? '' : key })}
        />
      );
    default:
      return (
        <TextInput
          {...field}
          value={textDefault}
          isMultiline={type === 'text' && multiline}
          onChange={(next) => onChange({ textDefault: next })}
        />
      );
  }
}
