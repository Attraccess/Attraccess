import { StatusAlert, useTranslations } from '@attraccess/plugins-frontend-ui';
import de from './de.json';
import en from './en.json';
import { ResourceDeviceRow } from './ResourceDeviceRow';
import { useResourceDevices } from './useResourceDevices';

/** Every device the flows of a resource use, whichever plugin it comes from. */
export function ResourceDevicesBody({ resourceId }: Readonly<{ resourceId: number }>) {
  const { t } = useTranslations({ en, de });
  const { devices, isError } = useResourceDevices(resourceId);
  return (
    <div data-cy="resource-devices">
      {isError && <StatusAlert status="warning" title={t('refreshError')} />}
      <ul className="divide-y divide-separator">
        {devices.map((device) => (
          <ResourceDeviceRow key={`${device.provider}/${device.id}`} resourceId={resourceId} device={device} />
        ))}
      </ul>
    </div>
  );
}
