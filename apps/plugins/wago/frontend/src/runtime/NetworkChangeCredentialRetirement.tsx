import { ConfirmableButton } from '@attraccess/plugins-frontend-ui';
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
  return (
    <>
      <p>{t('networkChange.retirementDescription')}</p>
      <ConfirmableButton
        status="warning"
        label={t('networkChange.retire')}
        isDisabled={isDisabled}
        onConfirm={onRetire}
        confirm={{ title: t('networkChange.retireConfirmTitle'), message: t('networkChange.retireConfirmMessage') }}
      />
      {showActionError && <p role="alert">{t('networkChange.actionFailed')}</p>}
    </>
  );
}
