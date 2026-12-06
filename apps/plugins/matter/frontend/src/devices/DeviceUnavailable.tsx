import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useMatterTranslations } from '../i18n';
import { statusOf } from '../matterApi';
import { useMatterErrorText } from '../useMatterErrorText';
import { RetryButton } from './RetryButton';

/**
 * Why a device page shows no device: it is not in the fabric (any more), or the sidecar cannot be asked now. Nothing of
 * the device itself is shown then; its history stays readable below, from the audit log.
 */
export function DeviceUnavailable({
  failure,
  onRetry,
}: Readonly<{ failure: unknown; onRetry: () => Promise<unknown> }>) {
  const { t } = useMatterTranslations();
  const errorText = useMatterErrorText();
  const gone = statusOf(failure) === 404;
  return (
    <StatusAlert
      status={gone ? 'accent' : 'danger'}
      title={t(gone ? 'devices.notInFabric.title' : 'devices.detailError')}
      data-cy="matter-device-error"
    >
      <span className="mt:block">
        {gone ? t('devices.notInFabric.text') : errorText(failure, (code) => `devices.liveError.${code}`)}
      </span>
      <RetryButton onRetry={onRetry} data-cy="matter-device-retry" />
    </StatusAlert>
  );
}
