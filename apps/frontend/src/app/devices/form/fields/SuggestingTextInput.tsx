import { ComboBox, Description, FieldError, Input, Label, ListBox } from '@heroui/react';
import { useReducer, useRef, type KeyboardEvent, type Ref } from 'react';
import { useDeviceForm } from '../DeviceFormContext';
import { useLiveSamples } from '../samples/LiveSamplesContext';
import {
  hasSuggestions,
  shortened,
  shownSuggestions,
  suggestionsOf,
  type Suggestion,
  type SuggestionSource,
} from '../samples/suggestions';
import { useConnectionServer } from '../samples/useConnectionServer';
import { useSamplesSelector } from '../samples/useSamplesSelector';
import { useFormTranslations } from '../useFormTranslations';

const NONE: readonly Suggestion[] = [];
/** Keys that move through the list: only a suggestion reached with them is taken by Enter or Tab. */
const NAVIGATION = new Set(['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Home', 'End']);

export interface SuggestingTextInputProps {
  /** Its place in the definition, where the API reports what is wrong with it. */
  path: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** What it suggests from what the server of its connection sent; any other text can still be typed. */
  source: SuggestionSource;
  description?: string;
  isRequired?: boolean;
  isReadOnly?: boolean;
  autoFocus?: boolean;
  inputRef?: Ref<HTMLInputElement>;
}

/**
 * A text field that offers what was seen on the broker while somebody types. Without suggestions it is a plain text
 * field: no button, no empty list.
 */
export function SuggestingTextInput(props: Readonly<SuggestingTextInputProps>) {
  const { path, label, value, onChange, source, description, isRequired, isReadOnly, autoFocus, inputRef } = props;
  const { t } = useFormTranslations();
  const { issueAt, clearIssue } = useDeviceForm();
  const live = useLiveSamples();
  const serverId = useConnectionServer(source.connectionId);
  const issue = issueAt(path);
  // Batches come every 250 ms: the field renders again for them only when it gets its first suggestion or loses its
  // last. The list is taken when it renders for another reason, such as typing, getting focus or opening, so rows do
  // not move under the pointer while it is open.
  const hasAny = useSamplesSelector(serverId, (samples) => hasSuggestions(samples, source), JSON.stringify(source));
  const [, refresh] = useReducer((count: number) => count + 1, 0);
  const suggestions = hasAny && live ? suggestionsOf(live.store.of(serverId), source) : NONE;
  const shown = shownSuggestions(suggestions, value);
  // A suggestion the pointer rests on is focused too; Enter or Tab must not put it in place of what was typed.
  const hasNavigated = useRef(false);
  const isKeyCommit = useRef(false);
  const set = (next: string) => {
    clearIssue(path);
    onChange(next);
  };
  const onKeyDownCapture = (event: KeyboardEvent) => {
    if (NAVIGATION.has(event.key)) hasNavigated.current = true;
    if ((event.key === 'Enter' || event.key === 'Tab') && !hasNavigated.current) {
      isKeyCommit.current = true;
      setTimeout(() => {
        isKeyCommit.current = false;
      });
    }
  };

  return (
    <ComboBox
      variant="secondary"
      isRequired={isRequired}
      isReadOnly={isReadOnly}
      autoFocus={autoFocus}
      // Spaced like the text fields and selects around it (see styles.css), not like other combo boxes.
      className="w-full min-w-0 gap-2"
      // Controlled even when empty: the list then opens by itself once suggestions arrive while the field has focus.
      items={shown}
      inputValue={value}
      onInputChange={(next) => {
        // The combo box also reports the text it already has, such as when it closes.
        if (next === value) return;
        hasNavigated.current = false;
        set(next);
      }}
      onOpenChange={(isOpen) => {
        // Not on opening: ArrowDown opens the list and reaches its first suggestion with the same key.
        if (isOpen) refresh();
        else hasNavigated.current = false;
      }}
      // The text is what counts; a suggestion is chosen only while the text is one. The combo box closes its list
      // when the chosen one changes, so a pick must change it.
      selectedKey={shown.some((suggestion) => suggestion.value === value) ? value : null}
      onSelectionChange={(key) => {
        if (key !== null && !isKeyCommit.current) set(String(key));
      }}
      allowsCustomValue
      isInvalid={issue !== undefined}
      validationBehavior="aria"
    >
      <Label>{label}</Label>
      <Input
        variant="secondary"
        ref={inputRef}
        spellCheck={false}
        autoComplete="off"
        data-cy={`device-field-${path}`}
        onFocus={refresh}
        onKeyDownCapture={onKeyDownCapture}
      />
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
