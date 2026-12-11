import { useDateTimeFormatter } from '@attraccess/plugins-frontend-ui';
import { Link } from '@heroui/react';
import type { MatterResourceDevice } from '../../../shared/resource-devices';
import { HealthChip } from '../devices/HealthChip';
import { useMatterTranslations } from '../i18n';
import { matterDevicePath } from '../matterPaths';
import { FlowLinks } from './FlowLinks';

/** One device of the resource: its health and since when, and the flows that use it. */
export function ResourceDeviceRow({ device }: Readonly<{ device: MatterResourceDevice }>) {
  const { t } = useMatterTranslations();
  const formatDateTime = useDateTimeFormatter();
  const { since, lastContactAt } = device.health;
  return (
    <li className="mt:flex mt:flex-col mt:gap-1">
      <div className="mt:flex mt:flex-wrap mt:items-center mt:gap-2">
        <Link href={matterDevicePath(device.nodeId)}>{device.name}</Link>
        {device.productName && device.productName !== device.name && (
          <span className="mt:text-muted">{device.productName}</span>
        )}
        <HealthChip state={device.health.state} size="sm" />
        {lastContactAt ? (
          <span className="mt:text-muted">{t('resource.lastContact', { time: formatDateTime(lastContactAt) })}</span>
        ) : (
          since && <span className="mt:text-muted">{t('resource.since', { time: formatDateTime(since) })}</span>
        )}
      </div>
      <FlowLinks flows={device.flows} />
    </li>
  );
}
