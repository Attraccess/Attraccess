import { useDateTimeFormatter } from '@attraccess/plugins-frontend-ui';
import { Chip, Link } from '@heroui/react';
import type { ShellyResourceDevice } from '../../../resource-devices-types';
import { useShellyTranslations } from '../i18n';
import { deviceHref } from './describeResourceSection';
import { FlowLinks } from './FlowLinks';

const COLORS = { online: 'success', offline: 'danger', unknown: 'default' } as const;

/** One device of the resource: its state, when it was checked, and the flows that use it. */
export function ResourceDeviceRow({ device }: Readonly<{ device: ShellyResourceDevice }>) {
  const { t } = useShellyTranslations();
  const formatDateTime = useDateTimeFormatter();
  return (
    <li className="sh:flex sh:flex-col sh:gap-1">
      <div className="sh:flex sh:flex-wrap sh:items-center sh:gap-2">
        <Link href={deviceHref(device.name)} aria-label={`${device.name}: ${t('resource.openDevice')}`}>
          {device.name}
        </Link>
        {device.model && <span className="sh:text-muted">{device.model}</span>}
        <Chip size="sm" variant="soft" color={COLORS[device.reachability]}>
          {t(`resource.state.${device.reachability}`)}
        </Chip>
        {device.checkedAt && (
          <span className="sh:text-muted">{t('resource.checked', { time: formatDateTime(device.checkedAt) })}</span>
        )}
      </div>
      <FlowLinks flows={device.flows} />
    </li>
  );
}
