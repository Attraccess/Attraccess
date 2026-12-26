import { Description, FieldError, Input, Label, TextArea, TextField } from '@heroui/react';
import type { ReactNode, Ref } from 'react';
import { useDeviceForm } from '../DeviceFormContext';

interface TextInputProps {
  /** Its place in the definition, where the API reports what is wrong with it. */
  path: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** The field was left. Another window or browser tab in front does not count: typing goes on after it. */
  onBlur?: () => void;
  description?: string;
  isRequired?: boolean;
  isReadOnly?: boolean;
  isMultiline?: boolean;
  /** Gets the focus when the page opens. */
  autoFocus?: boolean;
  inputRef?: Ref<HTMLInputElement & HTMLTextAreaElement>;
  /** Shown below the field, such as a button that fills something in. */
  children?: ReactNode;
}

export function TextInput(props: Readonly<TextInputProps>) {
  const { path, label, value, onChange, onBlur, description, isMultiline, inputRef, children, ...field } = props;
  const { issueAt, clearIssue } = useDeviceForm();
  const issue = issueAt(path);
  return (
    <TextField
      variant="secondary"
      {...field}
      className="w-full min-w-0"
      value={value}
      isInvalid={issue !== undefined}
      validationBehavior="aria"
      onChange={(next) => {
        clearIssue(path);
        onChange(next);
      }}
      onBlur={({ target }) => {
        if (document.activeElement !== target) onBlur?.();
      }}
    >
      <Label>{label}</Label>
      {isMultiline ? (
        <TextArea variant="secondary" ref={inputRef} rows={3} spellCheck={false} data-cy={`device-field-${path}`} />
      ) : (
        <Input
          variant="secondary"
          ref={inputRef}
          spellCheck={false}
          autoComplete="off"
          data-cy={`device-field-${path}`}
        />
      )}
      {children}
      {description && <Description>{description}</Description>}
      {issue && <FieldError>{issue}</FieldError>}
    </TextField>
  );
}
