import { ComboBox, Description, FieldError, Input, Label, ListBox } from '@heroui/react';
import { useMemo, type Ref } from 'react';
import { useDeviceForm } from '../DeviceFormContext';
import { shortened, shownSuggestions, type Suggestion } from '../samples/suggestions';
import { useFormTranslations } from '../useFormTranslations';

interface SuggestingTextInputProps {
  /** Its place in the definition, where the API reports what is wrong with it. */
  path: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** What was seen on the broker; any other text can still be typed. */
  suggestions: readonly Suggestion[];
  description?: string;
  isRequired?: boolean;
  isReadOnly?: boolean;
  inputRef?: Ref<HTMLInputElement>;
}

/**
 * A text field that offers what was seen on the broker while somebody types. Without suggestions it is a plain text
 * field: no button, no empty list.
 */
export function SuggestingTextInput(props: Readonly<SuggestingTextInputProps>) {
  const { path, label, value, onChange, suggestions, description, inputRef, ...field } = props;
  const { t } = useFormTranslations();
  const { issueAt, clearIssue } = useDeviceForm();
  const issue = issueAt(path);
  const shown = useMemo(() => shownSuggestions(suggestions, value), [suggestions, value]);
  const set = (next: string) => {
    clearIssue(path);
    onChange(next);
  };

  return (
    <ComboBox
      {...field}
      // Spaced like the text fields and selects around it (see styles.css), not like other combo boxes.
      className="w-full min-w-0 gap-2"
      items={shown}
      inputValue={value}
      onInputChange={(next) => {
        // The combo box also reports the text it already has, such as when it closes.
        if (next !== value) set(next);
      }}
      // The text is what counts; a suggestion is chosen only while the text is one. The combo box closes its list
      // when the chosen one changes, so a pick must change it.
      selectedKey={shown.some((suggestion) => suggestion.value === value) ? value : null}
      onSelectionChange={(key) => {
        if (key !== null) set(String(key));
      }}
      allowsCustomValue
      isInvalid={issue !== undefined}
      validationBehavior="aria"
    >
      <Label>{label}</Label>
      <Input ref={inputRef} spellCheck={false} autoComplete="off" data-cy={`device-field-${path}`} />
      {description && <Description>{description}</Description>}
      {issue && <FieldError>{issue}</FieldError>}
      <ComboBox.Popover>
        {/* The combo box adds its label after this one: "Seen on the MQTT server: Topic". */}
        <ListBox aria-label={t('samples.suggestions')}>
          {(suggestion: Suggestion) => (
            <ListBox.Item id={suggestion.value} textValue={suggestion.value}>
              <div className="flex min-w-0 flex-col">
                <Label className="break-all">{shortened(suggestion.value)}</Label>
                {suggestion.detail !== undefined && <Description>{shortened(suggestion.detail, 60)}</Description>}
              </div>
            </ListBox.Item>
          )}
        </ListBox>
      </ComboBox.Popover>
    </ComboBox>
  );
}
