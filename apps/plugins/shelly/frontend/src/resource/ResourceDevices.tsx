import { Chip } from '@heroui/react';
import { useSyncExternalStore } from 'react';
import { useShellyTranslations } from '../i18n';
import { withUnknownReachability } from './describeResourceSection';
import { FlowLinks } from './FlowLinks';
import type { ResourceAccess } from './resourceAccess';
import { ResourceDeviceRow } from './ResourceDeviceRow';
import { isAccessDenied, usesShelly, useResourceDevicesQuery } from './useResourceDevicesQuery';

/** Drawer body of the resource page's Shelly tile: every device the resource's flows use, deleted ones included. */
export function ResourceDevices({ resourceId, access }: Readonly<{ resourceId: number; access: ResourceAccess }>) {
  const allowed = useSyncExternalStore(access.subscribe, access.getSnapshot);
  const query = useResourceDevicesQuery(resourceId, allowed);
  const { t } = useShellyTranslations();
  // Unmount even cached data on permission loss. The endpoint enforces the permission on its own.
  if (!allowed || isAccessDenied(query.error) || !query.data || !usesShelly(query.data)) return null;
  const data = query.isError ? withUnknownReachability(query.data) : query.data;
  return (
    <ul aria-label={t('resource.list')} className="sh:flex sh:flex-col sh:gap-3 sh:text-sm">
      {data.devices.map((device) => (
        <ResourceDeviceRow key={device.deviceId} device={device} />
      ))}
      {data.missing.map((missing) => (
        <li key={`missing-${missing.deviceId}`} className="sh:flex sh:flex-col sh:gap-1">
          <Chip size="sm" variant="soft" color="warning" className="sh:self-start">
            {t('resource.deleted', { id: missing.deviceId })}
          </Chip>
          <FlowLinks flows={missing.flows} />
        </li>
      ))}
    </ul>
  );
}
