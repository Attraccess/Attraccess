import { ConfirmableButton } from '@attraccess/plugins-frontend-ui';
import { useWagoTranslations } from '../i18n';

/** "Stop setup" asks once, and says what stopping leaves behind. */
export function StopSetupButton({ erased, onStop }: { erased: boolean; onStop: () => void }) {
  const { t } = useWagoTranslations();
  return (
    <ConfirmableButton
      status="warning"
      label={t('setup.running.stop')}
      onConfirm={onStop}
      buttonProps={{ variant: 'secondary' }}
      confirm={{
        title: t('setup.running.stopTitle'),
        message: t(erased ? 'setup.running.stopErased' : 'setup.running.stopUnchanged'),
        confirmLabel: t('setup.running.stop'),
        cancelLabel: t('setup.running.keep'),
      }}
    />
  );
}
