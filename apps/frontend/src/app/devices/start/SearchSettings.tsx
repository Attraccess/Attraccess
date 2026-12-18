import { Button, Description, Disclosure, FieldError, Input, Label, TextField } from '@heroui/react';
import { useStartTranslations } from './useStartTranslations';

interface SearchSettingsProps {
  prefix: string;
  onChange: (prefix: string) => void;
  isValid: boolean;
}

/** The topic prefix of the search, folded away: nearly every device announces itself under the usual one. */
export function SearchSettings({ prefix, onChange, isValid }: Readonly<SearchSettingsProps>) {
  const { t } = useStartTranslations();
  return (
    <Disclosure>
      <Disclosure.Heading>
        <Button slot="trigger" size="sm" variant="ghost" data-cy="device-find-advanced">
          {t('find.advanced')}
          <Disclosure.Indicator />
        </Button>
      </Disclosure.Heading>
      <Disclosure.Content>
        <TextField
          value={prefix}
          onChange={onChange}
          isInvalid={!isValid}
          validationBehavior="aria"
          className="max-w-md py-2"
        >
          <Label>{t('find.prefix')}</Label>
          <Input spellCheck={false} autoComplete="off" />
          <Description>{t('find.prefixHint')}</Description>
          {!isValid && <FieldError>{t('find.prefixInvalid')}</FieldError>}
        </TextField>
      </Disclosure.Content>
    </Disclosure>
  );
}
