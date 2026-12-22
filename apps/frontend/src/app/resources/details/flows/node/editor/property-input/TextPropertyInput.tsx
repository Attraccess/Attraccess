import { Description, Input, TextArea, TextField } from '@heroui/react';
import { useCallback, type RefObject } from 'react';
import { InsertValueButton } from '../../../insertValue/InsertValueButton';
import { templateExpression } from '../../../insertValue/templatePath';
import { useTemplateInsertion } from '../../../insertValue/useTemplateInsertion';
import { DROP_TARGET_CLASS, useTemplatePathDrop } from '../../../insertValue/useTemplatePathDrop';
import { useSettingsReadOnly } from './settingsReadOnlyContext';
import { FieldLabelRow } from './FieldLabelRow';
import type { PropertyViewProps } from './ScalarPropertyInputs';

/**
 * A text on one line or several. One that takes expressions (`allowsTemplate`) offers "Insert value" and takes values
 * dragged onto it, inserted at the caret.
 */
export function TextPropertyInput<TValue>(props: PropertyViewProps<TValue>) {
  const { schema, value, isRequired, hideLabel, label, description, onChange } = props;
  const readOnly = useSettingsReadOnly();
  const text = value == null ? '' : String(value);
  const setText = useCallback((next: string) => onChange(next as TValue), [onChange]);
  const { inputRef, caretProps, insert, focusField } = useTemplateInsertion<HTMLInputElement & HTMLTextAreaElement>(
    text,
    setText,
  );
  const drop = useTemplatePathDrop((path) => insert(templateExpression(path)));
  const takesTemplate = schema.allowsTemplate === true;
  // View mode shows the value, not the button that would change it.
  const offersInsert = takesTemplate && !readOnly;
  const placeholder = hideLabel ? label : undefined;

  return (
    <TextField
      className="w-full"
      isRequired={isRequired}
      aria-label={hideLabel ? label : undefined}
      value={text}
      onChange={setText}
    >
      {/* Beside the actions the label no longer sits directly in the field: it needs the required marker itself. */}
      <FieldLabelRow
        label={hideLabel ? undefined : label}
        isRequired={isRequired}
        actions={
          offersInsert ? <InsertValueButton fieldLabel={label} onInsert={insert} focusField={focusField} /> : undefined
        }
      />
      {description && <Description className="block whitespace-pre-wrap">{description}</Description>}
      <div
        {...(takesTemplate ? drop.dropProps : {})}
        className={drop.isDropTarget ? DROP_TARGET_CLASS : undefined}
        data-template-drop-target={takesTemplate || undefined}
      >
        {schema.stringVariant === 'multiline' ? (
          <TextArea
            ref={inputRef as RefObject<HTMLTextAreaElement>}
            {...caretProps}
            className="w-full"
            placeholder={placeholder}
          />
        ) : (
          <Input
            ref={inputRef as RefObject<HTMLInputElement>}
            {...caretProps}
            className="w-full"
            type="text"
            placeholder={placeholder}
          />
        )}
      </div>
    </TextField>
  );
}
