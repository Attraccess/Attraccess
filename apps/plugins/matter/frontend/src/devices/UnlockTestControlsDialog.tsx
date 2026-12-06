import { StatusDialog } from '@attraccess/plugins-frontend-ui';
import { Checkbox } from '@heroui/react';
import { useState } from 'react';
import { useMatterTranslations } from '../i18n';

/** What unlocking the test controls means. Unlocks only once the checkbox is ticked. */
export function UnlockTestControlsDialog({
  isOpen,
  onClose,
  onUnlock,
}: Readonly<{ isOpen: boolean; onClose: () => void; onUnlock: () => void }>) {
  const { t } = useMatterTranslations();
  const [understood, setUnderstood] = useState(false);
  const close = () => {
    setUnderstood(false);
    onClose();
  };
  return (
    <StatusDialog
      isOpen={isOpen}
      status="warning"
      title={t('devices.commands.dialog.title')}
      onClose={close}
      action={{
        label: t('devices.commands.dialog.confirm'),
        isDisabled: !understood,
        onPress: () => {
          close();
          onUnlock();
        },
        'data-cy': 'matter-unlock-confirm',
      }}
      data-cy="matter-unlock-dialog"
    >
      <div className="mt:flex mt:flex-col mt:gap-3">
        <p>{t('devices.commands.dialog.switches')}</p>
        <p>{t('devices.commands.dialog.notSafety')}</p>
        <p>{t('devices.commands.dialog.noRepeat')}</p>
        <Checkbox isSelected={understood} onChange={setUnderstood} data-cy="matter-unlock-ack">
          <Checkbox.Content>
            <Checkbox.Control>
              <Checkbox.Indicator />
            </Checkbox.Control>
            {t('devices.commands.dialog.understand')}
          </Checkbox.Content>
        </Checkbox>
      </div>
    </StatusDialog>
  );
}
