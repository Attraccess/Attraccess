import { Description, Input, Label, TextField } from '@heroui/react';

export function TextInput({
  label,
  value,
  onChange,
  description,
  placeholder,
  required,
  isDisabled,
  type = 'text',
  dataCy,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  description?: string;
  placeholder?: string;
  required?: boolean;
  isDisabled?: boolean;
  type?: 'text' | 'number';
  dataCy?: string;
}) {
  return (
    <TextField value={value} onChange={onChange} isRequired={required} isDisabled={isDisabled} type={type} fullWidth>
      <Label>{label}</Label>
      <Input placeholder={placeholder} data-cy={dataCy} />
      {description && <Description>{description}</Description>}
    </TextField>
  );
}
