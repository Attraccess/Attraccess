import { StatusDialog } from '@attraccess/plugins-frontend-ui';
import { Description, FieldError, Input, Label, TextField } from '@heroui/react';
import { useState } from 'react';
import { TermExplanation } from '../glossary/TermExplanation';
import { useMatterTranslations } from '../i18n';

export const MAX_NAME_LENGTH = 100;

/** Claims an unclaimed device, with an optional name. The name is trimmed; empty means none. */
export function ClaimDialog({
  isOpen,
  busy,
  onClose,
  onClaim,
}: Readonly<{ isOpen: boolean; busy: boolean; onClose: () => void; onClaim: (displayName?: string) => void }>) {
  const { t } = useMatterTranslations();
  const [name, setName] = useState('');
  const tooLong = name.trim().length > MAX_NAME_LENGTH;
  return (
    <StatusDialog
      isOpen={isOpen}
      status="info"
      title={t('devices.claim.title')}
      onClose={() => {
        setName('');
        onClose();
      }}
      action={{
        label: t('devices.actions.claim'),
        isPending: busy,
        isDisabled: tooLong,
        onPress: () => onClaim(name.trim() === '' ? undefined : name.trim()),
        'data-cy': 'matter-claim-confirm',
      }}
      data-cy="matter-claim-dialog"
    >
      <div className="mt:flex mt:flex-col mt:gap-3">
        <p>
          <TermExplanation term="claiming" />
        </p>
        <TextField value={name} onChange={setName} isInvalid={tooLong}>
          <Label>{t('devices.claim.name')}</Label>
          <Input autoComplete="off" data-cy="matter-claim-name" />
          <Description>
            {t('help.field.name')} {t('devices.claim.nameHint')}
          </Description>
          <FieldError data-cy="matter-claim-name-error">{t('devices.validation.nameLength')}</FieldError>
        </TextField>
      </div>
    </StatusDialog>
  );
}
