import { Description, FieldError, Input, Label, TextField } from '@heroui/react';

export function TextInput({
  label,
  value,
  onChange,
  description,
  placeholder,
  required,
  isDisabled,
  type = 'text',
  inputMode,
  error,
  dataCy,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  description?: string;
  placeholder?: string;
  required?: boolean;
  isDisabled?: boolean;
  type?: 'text' | 'number' | 'password';
  inputMode?: 'numeric';
  /** What is wrong with the value; marks the field. */
  error?: string | null;
  dataCy?: string;
}) {
  return (
    <TextField
      value={value}
      onChange={onChange}
      isRequired={required}
      isDisabled={isDisabled}
      isInvalid={!!error}
      type={type}
      inputMode={inputMode}
      fullWidth
    >
      <Label>{label}</Label>
      <Input placeholder={placeholder} data-cy={dataCy} />
      {description && <Description>{description}</Description>}
      {error && <FieldError>{error}</FieldError>}
    </TextField>
  );
}
