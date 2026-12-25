import { Description, Label, Radio, RadioGroup } from '@heroui/react';

export interface DeleteSSOProviderOption<T extends string> {
  value: T;
  label: string;
  description: string;
  /** Set when the option is refused: the id of the text that says why. */
  refusedBy?: string;
}

interface Props<T extends string> {
  label: string;
  value: T | null;
  onChange: (value: T) => void;
  options: DeleteSSOProviderOption<T>[];
  dataCyPrefix: string;
}

/** One question of the delete dialog of an SSO provider. Nothing is preselected. */
export function DeleteSSOProviderChoice<T extends string>({
  label,
  value,
  onChange,
  options,
  dataCyPrefix,
}: Readonly<Props<T>>) {
  return (
    <RadioGroup value={value} onChange={(next) => onChange(next as T)}>
      <Label className="sr-only">{label}</Label>
      {options.map((option) => (
        <Radio
          key={option.value}
          value={option.value}
          isDisabled={!!option.refusedBy}
          aria-describedby={option.refusedBy}
          data-cy={`${dataCyPrefix}-${option.value}`}
        >
          <Radio.Content>
            <Radio.Control>
              <Radio.Indicator />
            </Radio.Control>
            <Label>{option.label}</Label>
          </Radio.Content>
          <Description>{option.description}</Description>
        </Radio>
      ))}
    </RadioGroup>
  );
}
