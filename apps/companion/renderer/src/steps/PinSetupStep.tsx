import { Button, FieldError, Heading, Input, Label, TextField } from '@heroui/react';
import { t } from '../translate';

interface Props {
  pinInput: string;
  pinConfirm: string;
  error: string;
  onPinInputChange: (v: string) => void;
  onPinConfirmChange: (v: string) => void;
  onSubmit: () => void;
}

export function PinSetupStep({ pinInput, pinConfirm, error, onPinInputChange, onPinConfirmChange, onSubmit }: Props) {
  return (
    <>
      <div>
        <Heading>{t('pin.setup.title')}</Heading>
        <p className="text-sm leading-5 text-muted">{t('pin.setup.description')}</p>
      </div>
      <TextField value={pinInput} onChange={onPinInputChange} type="password" isInvalid={!!error} fullWidth>
        <Label>{t('pin.label')}</Label>
        <Input placeholder={t('pin.setup.placeholder')} />
      </TextField>
      <TextField value={pinConfirm} onChange={onPinConfirmChange} type="password" isInvalid={!!error} fullWidth>
        <Label>{t('pin.setup.confirmLabel')}</Label>
        <Input placeholder={t('pin.setup.confirmPlaceholder')} />
        <FieldError>{error}</FieldError>
      </TextField>
      <Button variant="primary" fullWidth onPress={onSubmit}>
        {t('pin.setup.submit')}
      </Button>
    </>
  );
}
