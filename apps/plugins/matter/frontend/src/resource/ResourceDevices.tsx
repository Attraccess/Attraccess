import { AlertStatusIcon } from '@attraccess/plugins-frontend-ui';
import { Alert, Chip } from '@heroui/react';
import { useMatterTranslations } from '../i18n';
import { useMatterPermissions } from '../permissions';
import { withUnknownHealth } from './describeResourceSection';
import { FlowLinks } from './FlowLinks';
import { ResourceDeviceRow } from './ResourceDeviceRow';
import { isAccessDenied, usesMatter, useResourceDevicesQuery } from './useResourceDevicesQuery';

/** Drawer body of the resource page's Matter tile: every device the resource's flows use, removed ones included. */
export function ResourceDevices({ resourceId }: Readonly<{ resourceId: number }>) {
  const { canReadResourceDevices: canRead } = useMatterPermissions();
  const query = useResourceDevicesQuery(resourceId, canRead);
  const { t } = useMatterTranslations();
  // Unmount even cached data on permission loss. The endpoint enforces the permission on its own.
  if (!canRead || isAccessDenied(query.error) || !query.data || !usesMatter(query.data)) return null;
  const data = query.isError ? withUnknownHealth(query.data) : query.data;
  return (
    <div className="mt:flex mt:flex-col mt:gap-3">
      {!data.sidecarAvailable && (
        <Alert status="warning">
          <AlertStatusIcon status="warning" />
          <Alert.Content>
            <Alert.Description>{t('resource.sidecarUnavailable')}</Alert.Description>
          </Alert.Content>
        </Alert>
      )}
      <ul aria-label={t('resource.list')} className="mt:flex mt:flex-col mt:gap-3 mt:text-sm">
        {data.devices.map((device) => (
          <ResourceDeviceRow key={device.nodeId} device={device} />
        ))}
        {data.missing.map((missing) => (
          <li key={`missing-${missing.nodeId}`} className="mt:flex mt:flex-col mt:gap-1">
            <Chip size="sm" variant="soft" color="warning" className="mt:self-start">
              {t('resource.removed', { id: missing.nodeId })}
            </Chip>
            <FlowLinks flows={missing.flows} />
          </li>
        ))}
      </ul>
    </div>
  );
}
