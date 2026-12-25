import { Description, Label, Radio, RadioGroup } from '@heroui/react';

export interface ChoiceRadioOption<T extends string> {
  value: T;
  label: string;
  description: string;
  /** Set when the option is refused: the id of the text that says why. */
  refusedBy?: string;
}

interface Props<T extends string> {
  /** The question. */
  label: string;
  /** For a question that the text above already asks: only screen readers get the label. */
  isLabelHidden?: boolean;
  value: T | null;
  onChange: (value: T) => void;
  options: ChoiceRadioOption<T>[];
  dataCyPrefix: string;
}

/** One question with described answers, for a dialog. An answer that is refused stays visible, with the reason. */
export function ChoiceRadioGroup<T extends string>({
  label,
  isLabelHidden = false,
  value,
  onChange,
  options,
  dataCyPrefix,
}: Readonly<Props<T>>) {
  return (
    <RadioGroup value={value} onChange={(next) => onChange(next as T)}>
      <Label className={isLabelHidden ? 'sr-only' : undefined}>{label}</Label>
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
