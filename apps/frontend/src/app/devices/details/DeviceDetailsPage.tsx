import { useDevicesGetOne } from '@attraccess/react-query-client';
import { PageHeader, StatusAlert, useDateTimeFormatter } from '@attraccess/plugins-frontend-ui';
import { Spinner } from '@heroui/react';
import { useParams } from 'react-router-dom';
import { isNotFoundError } from '../../../api/isNotFoundError';
import { DeviceHealthChip } from '../shared/DeviceHealthChip';
import { DEVICES_PATH } from '../shared/devicePaths';
import { DeviceAttention } from './DeviceAttention';
import { DeviceFlows } from './DeviceFlows';
import { DeviceHeader } from './DeviceHeader';
import { DevicePart } from './DevicePart';
import { useDetailsTranslations } from './useDetailsTranslations';

const REFETCH_MS = 15_000;

/** Everything about one device: what it reports now, what it offers to flows and which flows use it. */
export function DeviceDetailsPage() {
  const { t } = useDetailsTranslations();
  const formatTime = useDateTimeFormatter();
  const { provider = '', deviceId = '' } = useParams<{ provider: string; deviceId: string }>();
  const { data: device, error } = useDevicesGetOne({ path: { provider, deviceId } }, undefined, {
    refetchInterval: REFETCH_MS,
    retry: (failures, failure) => !isNotFoundError(failure) && failures < 2,
  });
  const isGone = isNotFoundError(error);

  if (!device || isGone) {
    return (
      <div>
        <PageHeader title={t('fallbackTitle')} backTo={DEVICES_PATH} />
        {error ? (
          <StatusAlert status={isGone ? 'warning' : 'danger'} title={t(isGone ? 'notFound' : 'loadError')}>
            {isGone ? t('notFoundText') : undefined}
          </StatusAlert>
        ) : (
          <Spinner aria-label={t('loading')} />
        )}
      </div>
    );
  }

  const parts = device.parts.filter(
    ({ states, events, actions }) => states.length + events.length + actions.length > 0,
  );
  return (
    <div data-cy="device-details">
      <DeviceHeader device={device} />
      <div className="flex flex-col gap-6">
        {error && <StatusAlert status="warning" title={t('refreshError')} />}
        <div className="flex flex-wrap items-baseline gap-2">
          <DeviceHealthChip health={device.health} missing={device.missing} />
          {device.health.since && (
            <span className="text-xs text-muted">{t('since', { time: formatTime(device.health.since) })}</span>
          )}
        </div>
        <DeviceAttention attention={device.attention} />
        {!device.custom && device.link && (
          <p className="text-sm text-muted">{t('setUpHint', { provider: device.providerName })}</p>
        )}
        {parts.map((part) => (
          <DevicePart key={part.key} part={part} />
        ))}
        {parts.length === 0 && !device.missing && <p className="text-sm text-muted">{t('nothing')}</p>}
        <DeviceFlows flows={device.flows} parts={device.parts} />
      </div>
    </div>
  );
}
