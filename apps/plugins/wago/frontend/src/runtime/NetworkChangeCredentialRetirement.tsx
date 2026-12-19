import { ConfirmableButton } from '@attraccess/plugins-frontend-ui';
import { useRef } from 'react';
import { RemovalDialogMessage, type RemovalDialogMessageHandle } from '../controllers/RemovalDialogMessage';
import { useWagoTranslations } from '../i18n';

interface NetworkChangeCredentialRetirementProps {
  isDisabled: boolean;
  /** Revokes the previous brokers' logins; rejects when that failed, so the confirmation stays open. */
  onRetire: () => Promise<unknown>;
  showActionError: boolean;
}

/** Offers to retire the MQTT credentials a completed network change left behind. */
export function NetworkChangeCredentialRetirement({
  isDisabled,
  onRetire,
  showActionError,
}: NetworkChangeCredentialRetirementProps) {
  const { t } = useWagoTranslations();
  const message = useRef<RemovalDialogMessageHandle>(null);
  // The open confirmation covers the page, so a failure is shown inside it as well as below the button.
  const retire = async () => {
    message.current?.showError(null);
    try {
      await onRetire();
    } catch (error) {
      message.current?.showError(t('networkChange.actionFailed'));
      throw error;
    }
  };
  return (
    <>
      <p>{t('networkChange.retirementDescription')}</p>
      <ConfirmableButton
        status="warning"
        label={t('networkChange.retire')}
        isDisabled={isDisabled}
        onConfirm={retire}
        confirm={{
          title: t('networkChange.retireConfirmTitle'),
          message: <RemovalDialogMessage ref={message}>{t('networkChange.retireConfirmMessage')}</RemovalDialogMessage>,
        }}
      />
      {showActionError && <p role="alert">{t('networkChange.actionFailed')}</p>}
    </>
  );
}
