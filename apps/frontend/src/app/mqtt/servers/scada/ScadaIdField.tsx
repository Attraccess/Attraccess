import { Description, FieldError, Input, Label, TextField } from '@heroui/react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { isSparkplugId } from './sparkplugId';
import en from './en.json';
import de from './de.json';

interface ScadaIdFieldProps {
  label: string;
  description?: string;
  value: string;
  onChange: (value: string) => void;
  isRequired?: boolean;
  'data-cy': string;
}

export function ScadaIdField({
  label,
  description,
  value,
  onChange,
  isRequired,
  ...rest
}: Readonly<ScadaIdFieldProps>) {
  const { t } = useTranslations({ en, de });
  const invalid = value === '' ? Boolean(isRequired) : !isSparkplugId(value);
  return (
    <TextField value={value} onChange={onChange} isInvalid={invalid} isRequired={isRequired}>
      <Label>{label}</Label>
      <Input data-cy={rest['data-cy']} />
      {description && <Description>{description}</Description>}
      <FieldError>{t('invalidId')}</FieldError>
    </TextField>
  );
}
