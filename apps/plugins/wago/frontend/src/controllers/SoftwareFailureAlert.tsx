import { Button, StatusAlert, useDateTimeFormatter } from '@attraccess/plugins-frontend-ui';
import { Disclosure } from '@heroui/react';
import type { ControllerSoftware, SoftwareFailure } from '../../../shared/management';
import { useRetrySoftwareMutation } from '../api/queries';
import { useWagoTranslations } from '../i18n';

interface SoftwareFailureAlertProps {
  controllerId: number;
  software: ControllerSoftware;
  failure: SoftwareFailure;
  isDisabled: boolean;
  /** Absent while a setup of this controller is unfinished. */
  onSetUpAgain?: () => void;
}

/** Why an update failed and what runs now, with "Try again". The old version is only claimed when confirmed. */
export function SoftwareFailureAlert(props: SoftwareFailureAlertProps) {
  const { controllerId, software, failure, isDisabled, onSetUpAgain } = props;
  const { t, tBackendMessage } = useWagoTranslations();
  const formatDateTime = useDateTimeFormatter({ showSeconds: true });
  const retry = useRetrySoftwareMutation(controllerId);
  const restored = !failure.restored
    ? t('management.failure.notRestored')
    : software.from
      ? t('management.failure.restored', { version: software.from })
      : t('management.failure.restoredUnknownVersion');
  const details = [
    `${t('management.failure.reason')}: ${failure.reason}`,
    `${t('management.failure.versions')}: ${software.from ?? '?'} → ${software.to ?? '?'}`,
    `${t('management.failure.time')}: ${formatDateTime(failure.at)}`,
    ...(failure.details ? [failure.details] : []),
  ].join('\n');
  return (
    <div className="wg:flex wg:flex-col wg:items-start wg:gap-2">
      <StatusAlert status="danger" title={t('management.failure.title')} role="alert">
        {t(`management.failure.reasons.${failure.reason}`)} {restored}
      </StatusAlert>
      <div className="wg:flex wg:flex-wrap wg:gap-2">
        <Button isPending={retry.isPending} isDisabled={isDisabled} onPress={() => retry.mutate()}>
          {t('management.failure.tryAgain')}
        </Button>
        {onSetUpAgain && (
          <Button variant="secondary" isDisabled={isDisabled} onPress={onSetUpAgain}>
            {t('management.setUpAgain')}
          </Button>
        )}
      </div>
      {retry.error && <StatusAlert status="danger">{tBackendMessage(retry.error.message)}</StatusAlert>}
      <Disclosure className="wg:w-full">
        <Disclosure.Heading>
          <Button slot="trigger" variant="ghost" size="sm" className="wg:-ml-3">
            <span className="wg:flex wg:items-center wg:gap-1">
              {t('management.failure.details')}
              <Disclosure.Indicator />
            </span>
          </Button>
        </Disclosure.Heading>
        <Disclosure.Content>
          <Disclosure.Body>
            <pre className="wg:max-w-full wg:whitespace-pre-wrap wg:break-all wg:text-sm">{details}</pre>
          </Disclosure.Body>
        </Disclosure.Content>
      </Disclosure>
    </div>
  );
}
