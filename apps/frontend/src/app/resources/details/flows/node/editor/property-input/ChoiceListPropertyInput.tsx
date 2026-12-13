import { Checkbox, CheckboxGroup, Description, Label } from '@heroui/react';
import type { EnumValue, PropertyViewProps } from './ScalarPropertyInputs';

/** An array with `uniqueItems` whose items are a fixed set of choices: one checkbox per choice. */
export function ChoiceListPropertyInput<TValue>(
  props: PropertyViewProps<TValue> & { enumLabel: (item: EnumValue) => string },
) {
  const { schema, value, isRequired, hideLabel, label, description, onChange, enumLabel } = props;
  const chosen = Array.isArray(value) ? value.map(String) : [];
  const offered = schema.items?.oneOf ?? [];
  // A saved choice that is no longer offered stays visible, so it can be taken out.
  const withdrawn = chosen.filter((key) => !offered.some((item) => String(item.const) === key));
  const choices: EnumValue[] = [...offered, ...withdrawn.map((key) => ({ const: key }))];

  return (
    <CheckboxGroup
      aria-label={hideLabel ? label : undefined}
      isRequired={isRequired}
      isInvalid={withdrawn.length > 0}
      value={chosen}
      onChange={(keys) =>
        onChange(
          choices.filter((item) => keys.includes(String(item.const))).map((item) => item.const) as unknown as TValue,
        )
      }
    >
      {!hideLabel && <Label>{label}</Label>}
      {description && <Description className="whitespace-pre-wrap">{description}</Description>}
      {choices.map((item) => (
        <Checkbox key={String(item.const)} value={String(item.const)}>
          <Checkbox.Content>
            <Checkbox.Control>
              <Checkbox.Indicator />
            </Checkbox.Control>
            <Label>{enumLabel(item)}</Label>
          </Checkbox.Content>
        </Checkbox>
      ))}
    </CheckboxGroup>
  );
}
