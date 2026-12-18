import { Button, PageHeader, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { Spinner } from '@heroui/react';
import { useParams } from 'react-router-dom';
import { DEVICES_PATH } from '../shared/devicePaths';
import { DeviceDetails } from './DeviceDetails';
import { useDetailsTranslations } from './useDetailsTranslations';
import { useDeviceLive } from './useDeviceLive';

/** One device: what it reports now, what can be tried on it, how it is set up and which flows use it. */
export function DeviceDetailsPage() {
  const { t } = useDetailsTranslations();
  const { provider = '', deviceId = '', '*': tabPath = '' } = useParams();
  const { query, isGone, events, isLive } = useDeviceLive(provider, deviceId);
  const { data: device, error, refetch, isFetching } = query;

  if (device && !isGone) {
    return (
      <DeviceDetails device={device} tabPath={tabPath} isLive={isLive} seen={events} hasRefreshError={Boolean(error)} />
    );
  }
  return (
    <div>
      <PageHeader title={t('fallbackTitle')} backTo={DEVICES_PATH} />
      {error ? (
        <StatusAlert status={isGone ? 'warning' : 'danger'} title={t(isGone ? 'notFound' : 'loadError')}>
          {isGone ? (
            t('notFoundText')
          ) : (
            <Button size="sm" variant="secondary" isPending={isFetching} onPress={() => void refetch()}>
              {t('retry')}
            </Button>
          )}
        </StatusAlert>
      ) : (
        <Spinner aria-label={t('loading')} />
      )}
    </div>
  );
}
