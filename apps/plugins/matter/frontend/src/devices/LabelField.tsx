import { Description, FieldError, Input, Label, TextField } from '@heroui/react';
import { useMatterTranslations } from '../i18n';
import { MAX_LABEL_LENGTH } from './labelLimits';

/** One NodeLabel input, with the length limit the device has. Used by the name editors and the naming step. */
export function LabelField({
  label,
  value,
  onChange,
  help,
  dataCy,
}: Readonly<{
  label: string;
  value: string;
  onChange: (value: string) => void;
  help?: string;
  dataCy: string;
}>) {
  const { t } = useMatterTranslations();
  return (
    <TextField
      value={value}
      onChange={onChange}
      isInvalid={value.trim().length > MAX_LABEL_LENGTH}
      className="mt:w-full"
    >
      <Label>{label}</Label>
      <Input autoComplete="off" data-cy={dataCy} />
      {help && (
        <Description>
          {help} {t('devices.label.maxLength', { max: MAX_LABEL_LENGTH })}
        </Description>
      )}
      {/* HeroUI hides the description while the field is invalid, so the error carries the limit. */}
      <FieldError data-cy={`${dataCy}-error`}>{t('devices.validation.length', { max: MAX_LABEL_LENGTH })}</FieldError>
    </TextField>
  );
}
