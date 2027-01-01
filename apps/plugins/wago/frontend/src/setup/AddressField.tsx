import { Description, FieldError, Input, Label, TextField } from '@heroui/react';
import { useState } from 'react';
import { isPrivateIpv4 } from '../../../shared/private-address';
import { useWagoTranslations } from '../i18n';

interface AddressFieldProps {
  value: string;
  onChange: (value: string) => void;
}

/** Complains once the field is left, or as soon as the entry is long enough to be a whole address. */
export function AddressField({ value, onChange }: AddressFieldProps) {
  const { t } = useWagoTranslations();
  const [left, setLeft] = useState(false);
  const typed = value.trim();
  return (
    <TextField
      autoFocus
      className="wg:max-w-sm"
      value={value}
      onChange={onChange}
      onBlur={() => setLeft(true)}
      onKeyDown={(event) => event.key === 'Enter' && setLeft(true)}
      isInvalid={!!typed && !isPrivateIpv4(typed) && (left || typed.length > 6)}
    >
      <Label>{t('setup.find.address')}</Label>
      <Input />
      <Description>{t('setup.find.addressHint')}</Description>
      <FieldError>{t('setup.find.addressError')}</FieldError>
    </TextField>
  );
}
