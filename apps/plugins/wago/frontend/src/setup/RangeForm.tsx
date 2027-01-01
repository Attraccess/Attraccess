import { Button } from '@attraccess/plugins-frontend-ui';
import { Description, FieldError, Form, Input, Label, TextField } from '@heroui/react';
import { useState } from 'react';
import { isPrivateIpv4 } from '../../../shared/private-address';
import { useWagoTranslations } from '../i18n';

/** A range the server would search: a private address and a prefix from /22 on, as `192.168.1.0/24`. */
function isPrivateRange(value: string): boolean {
  const [address, prefix, ...rest] = value.split('/');
  return !rest.length && /^(2[2-9]|3[0-2])$/.test(prefix ?? '') && isPrivateIpv4(address);
}

/** Asked when nothing told Attraccess which network the controllers are in. */
export function RangeForm({ onSearch }: { onSearch: (range: string) => void }) {
  const { t } = useWagoTranslations();
  const [value, setValue] = useState('');
  const [left, setLeft] = useState(false);
  const range = value.trim();
  const valid = isPrivateRange(range);
  return (
    <Form
      className="wg:flex wg:flex-col wg:items-start wg:gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (valid) onSearch(range);
      }}
    >
      <TextField
        value={value}
        onChange={setValue}
        onBlur={() => setLeft(true)}
        onKeyDown={(event) => event.key === 'Enter' && setLeft(true)}
        isInvalid={left && !!range && !valid}
      >
        <Label>{t('setup.find.range')}</Label>
        <Input />
        <Description>{t('setup.find.rangeHint')}</Description>
        <FieldError>{t('setup.find.rangeError')}</FieldError>
      </TextField>
      <Button type="submit" variant="secondary" isDisabled={!valid}>
        {t('setup.find.search')}
      </Button>
    </Form>
  );
}
