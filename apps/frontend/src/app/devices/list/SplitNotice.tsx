import { useDevicesDismissSplitNotice, useDevicesGetAll, useDevicesGetSplitNotice } from '@attraccess/react-query-client';
import { Button, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { devicePath } from '../shared/devicePaths';
import { useListTranslations } from './useListTranslations';

/** Devices that the update split into an HTTP and an MQTT device, until somebody dismisses the notice. */
export function SplitNotice() {
  const { t } = useListTranslations();
  const queryClient = useQueryClient();
  const { data } = useDevicesGetSplitNotice();
  const { data: list } = useDevicesGetAll({});
  // The devices are named after the split: say what they are called, not what the update would have called them.
  const nameOf = (provider: string, id: string, fallback: string) =>
    list?.devices.find((device) => device.provider === provider && device.id === id)?.name ?? fallback;
  const { mutate, isPending } = useDevicesDismissSplitNotice(undefined, {
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['DevicesGetSplitNotice'] }),
  });
  if (!data || data.splits.length === 0) return null;

  return (
    <div className="mb-4">
      <StatusAlert status="warning" title={t('split.title')} data-cy="device-split-notice">
        <ul className="flex flex-col gap-2">
          {data.splits.map((split) => (
            <li key={`${split.httpDeviceId}-${split.mqttDeviceId}`} className="wrap-anywhere">
              {t(split.httpDeviceId ? 'split.text' : 'split.textServers', { name: split.name })}{' '}
              {split.httpDeviceId && (
                <Link
                  to={devicePath({ provider: 'http', id: split.httpDeviceId })}
                  className="text-accent hover:underline"
                >
                  {nameOf('http', split.httpDeviceId, t('split.http', { name: split.name }))}
                </Link>
              )}
              {split.httpDeviceId && split.mqttDeviceId && ', '}
              {split.mqttDeviceId && (
                <Link
                  to={devicePath({ provider: 'mqtt', id: split.mqttDeviceId })}
                  className="text-accent hover:underline"
                >
                  {nameOf('mqtt', split.mqttDeviceId, t('split.mqtt', { name: split.name }))}
                </Link>
              )}
              {split.otherMqttDeviceIds.map((id, index) => (
                <span key={id}>
                  ,{' '}
                  <Link to={devicePath({ provider: 'mqtt', id })} className="text-accent hover:underline">
                    {nameOf('mqtt', id, t('split.otherMqtt', { name: split.name, count: index + 2 }))}
                  </Link>
                </span>
              ))}
              {(split.unresolvedNodes ?? 0) > 0 && ` ${t('split.unresolved', { count: split.unresolvedNodes })}`}
            </li>
          ))}
        </ul>
        <Button
          size="sm"
          variant="secondary"
          className="mt-3"
          isPending={isPending}
          onPress={() => mutate({})}
          data-cy="device-split-dismiss"
        >
          {t('split.dismiss')}
        </Button>
      </StatusAlert>
    </div>
  );
}
