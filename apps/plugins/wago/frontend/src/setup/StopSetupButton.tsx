import { ConfirmableButton, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useWagoTranslations } from '../i18n';

interface StopSetupButtonProps {
  erased: boolean;
  /** The last request to stop did not get through. */
  failed: boolean;
  /** The dialog stays open when this rejects. */
  onStop: () => Promise<unknown>;
}

/** "Stop setup" asks once, and says what stopping leaves behind. */
export function StopSetupButton({ erased, failed, onStop }: StopSetupButtonProps) {
  const { t } = useWagoTranslations();
  return (
    <ConfirmableButton
      status="warning"
      label={t('setup.running.stop')}
      onConfirm={onStop}
      buttonProps={{ variant: 'secondary' }}
      confirm={{
        title: t('setup.running.stopTitle'),
        message: (
          <div className="wg:flex wg:flex-col wg:gap-3">
            <p>{t(erased ? 'setup.running.stopErased' : 'setup.running.stopUnchanged')}</p>
            {failed && <StatusAlert status="danger" role="alert" title={t('setup.requestFailed')} />}
          </div>
        ),
        confirmLabel: t('setup.running.stop'),
        cancelLabel: t('setup.running.keep'),
      }}
    />
  );
}
