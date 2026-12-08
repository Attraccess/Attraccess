import { Description, Label, Radio, RadioGroup } from '@heroui/react';
import type { EnumValue, PropertyViewProps } from '../ScalarPropertyInputs';

/** `controlKind: 'modeSelect'`: a few `oneOf` choices side by side instead of a dropdown. */
export function ModeSelectPropertyInput<TValue>(
  props: PropertyViewProps<TValue> & { enumLabel: (item: EnumValue) => string },
) {
  const { schema, value, isRequired, hideLabel, label, description, onChange, enumLabel } = props;
  const choices = schema.oneOf ?? [];
  const selected = choices.find((item) => String(item.const) === String(value));
  return (
    <RadioGroup
      orientation="horizontal"
      aria-label={hideLabel ? label : undefined}
      isRequired={isRequired}
      isReadOnly={schema.readOnly}
      value={selected ? String(selected.const) : null}
      onChange={(key) => {
        const choice = choices.find((item) => String(item.const) === key);
        if (choice) onChange(choice.const as TValue);
      }}
    >
      {!hideLabel && <Label>{label}</Label>}
      <div className="flex flex-wrap gap-x-4 gap-y-2">
        {choices.map((item) => (
          <Radio key={String(item.const)} value={String(item.const)}>
            <Radio.Content>
              <Radio.Control>
                <Radio.Indicator />
              </Radio.Control>
              <Label>{enumLabel(item)}</Label>
            </Radio.Content>
          </Radio>
        ))}
      </div>
      {description && <Description className="whitespace-pre-wrap">{description}</Description>}
    </RadioGroup>
  );
}
