import { Button, FieldError, Heading, Input, Label, TextField } from '@heroui/react';
import { t } from '../translate';

interface Props {
  title: string;
  description: string;
  submitLabel: string;
  pinEntry: string;
  error: string;
  isChecking: boolean;
  onPinEntryChange: (v: string) => void;
  onSubmit: () => void;
}

export function PinEntryStep({
  title,
  description,
  submitLabel,
  pinEntry,
  error,
  isChecking,
  onPinEntryChange,
  onSubmit,
}: Props) {
  return (
    <>
      <div>
        <Heading>{title}</Heading>
        <p className="text-sm leading-5 text-muted">{description}</p>
      </div>
      <TextField value={pinEntry} onChange={onPinEntryChange} type="password" isInvalid={!!error} fullWidth>
        <Label>{t('pin.label')}</Label>
        <Input placeholder={t('pin.placeholder')} />
        <FieldError>{error}</FieldError>
      </TextField>
      <Button variant="primary" fullWidth isDisabled={isChecking || !pinEntry} onPress={onSubmit}>
        {submitLabel}
      </Button>
    </>
  );
}
